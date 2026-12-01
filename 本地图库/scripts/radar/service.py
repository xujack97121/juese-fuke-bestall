import contextlib
import importlib.util
import json
import os
import re
import sys
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlencode, urlsplit

import requests
import yaml
from topics import Topics


HOME = Path(os.environ['RADAR_HOME'])
TREND = HOME / 'TrendRadar-02a448c20f7bb029b68781bbc66396110a6ec9b9'
SNAPSHOT = HOME / 'douyin.json'
trend_lock = threading.Lock()
last_attempt = 0
last_error = ''
public_lock = threading.Lock()
public_cache = None
public_attempt = 0


def cover_urls(record):
    cover = record.get('word_cover') or record.get('cover') or record.get('image')
    values = cover.get('url_list') if isinstance(cover, dict) else [cover]
    urls = []
    for value in values if isinstance(values, list) else []:
        if isinstance(value, str) and re.fullmatch(r'https://(?:[a-z0-9-]+\.)*douyinpic\.com/[^\s\\]+', value) and value not in urls:
            urls.append(value)
    return urls[:2]


def public_hot_data():
    global public_cache, public_attempt
    with public_lock:
        now = time.monotonic()
        if public_cache and now - public_cache[0] < 300:
            return *public_cache[1:], ''
        warning = '抖音实时热点接口暂不可用，请稍后重试。'
        if not public_attempt or now - public_attempt >= 30:
            public_attempt = now
            try:
                response = requests.get('https://aweme.snssdk.com/aweme/v1/hot/search/list/', params={'aid': 1128, 'detail_list': 1}, timeout=4)
                response.raise_for_status()
                payload = response.json()
                if not isinstance(payload, dict) or payload.get('status_code') != 0 or not isinstance(payload.get('data'), dict):
                    raise ValueError('no board')
                public_cache = (now, payload['data'], datetime.now(timezone.utc).isoformat())
                return *public_cache[1:], ''
            except (requests.RequestException, ValueError):
                pass
        if public_cache:
            return *public_cache[1:], warning
        raise RuntimeError(warning)


def rising_snapshot():
    platforms = yaml.safe_load((TREND / 'config/config.yaml').read_text())['platforms']
    if not platforms.get('enabled') or not any(source['id'] == 'douyin' and source.get('enabled', True) for source in platforms['sources']):
        raise RuntimeError('本机未启用抖音数据源。')
    if os.getenv('RADAR_NEWSNOW_URL') or platforms.get('api_url'):
        raise RuntimeError('当前使用自定义热榜源，未接入抖音实时上升热点。')
    data, checked_at, warning = public_hot_data()
    records = data.get('trending_list')
    if not isinstance(records, list):
        raise RuntimeError('抖音本次未提供实时上升榜单，请稍后重试。')
    rows = []
    for rank, record in enumerate(records, 1):
        if not isinstance(record, dict) or not isinstance(record.get('word'), str) or not record['word'].strip():
            continue
        title = record['word'].strip()
        topic_id = str(record.get('sentence_id', ''))
        url = 'https://www.douyin.com/' + ('hot/' + topic_id if re.fullmatch(r'[0-9]+', topic_id) else 'search/' + quote(title, safe=''))
        rows.append({'rank': rank, 'title': title, 'url': url, 'covers': cover_urls(record), 'delta': None})
    return {'items': rows, 'checkedAt': checked_at, 'provider': '抖音 · 实时上升热点', 'sourceCached': False, 'warning': warning}


def add_topic_covers(rows):
    try:
        data, _, _ = public_hot_data()
        records = data['word_list']
        by_id, by_title = {}, {}
        for record in records:
            urls = cover_urls(record)
            if urls:
                by_id[str(record.get('sentence_id', ''))] = urls
                by_title[str(record.get('word', '')).strip()] = urls
        for row in rows:
            topic = re.fullmatch(r'/hot/(\d+)/?', urlsplit(row['url']).path)
            if not row['covers']:
                row['covers'] = by_id.get(topic[1], []) if topic else by_title.get(row['title'], [])
    except (RuntimeError, ValueError, KeyError, TypeError, AttributeError):
        return


def snapshot():
    global last_attempt, last_error
    with trend_lock:
        previous = json.loads(SNAPSHOT.read_text()) if SNAPSHOT.is_file() else None
        if (previous and all('covers' in row for row in previous['items']) and time.time() - previous['timestamp'] < 300) or time.monotonic() - last_attempt < 30 and last_attempt:
            if previous:
                return {**previous, 'warning': last_error}
            raise RuntimeError(last_error)
        last_attempt = time.monotonic()
        try:
            platforms = yaml.safe_load((TREND / 'config/config.yaml').read_text())['platforms']
            source = next(source for source in platforms['sources'] if source['id'] == 'douyin')
            if not platforms['enabled'] or source.get('enabled') is False:
                raise ValueError('disabled')
            spec = importlib.util.spec_from_file_location('trendradar_fetcher', TREND / 'trendradar/crawler/fetcher.py')
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            fetcher = module.DataFetcher(api_url=os.getenv('RADAR_NEWSNOW_URL') or platforms.get('api_url'))
            with contextlib.redirect_stdout(sys.stderr):
                raw, _, _ = fetcher.fetch_data(source['id'], max_retries=0)
            provider = 'NewsNow'
            if raw:
                payload = json.loads(raw)
            elif not (os.getenv('RADAR_NEWSNOW_URL') or platforms.get('api_url')):
                fallback = requests.get('https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/', timeout=10)
                fallback.raise_for_status()
                board = fallback.json()
                if board.get('status_code') != 0:
                    raise ValueError('no board')
                provider = '抖音公开热词榜（备用源）'
                payload = {'items': [{'title': record['word'], 'url': 'https://www.douyin.com/search/' + quote(record['word'], safe='')}
                                     for record in board['word_list'] if record.get('word')]}
            else:
                raise ValueError('custom source unavailable')
            items = payload['items']
            if not isinstance(items, list) or fetcher._check_domain_safety(items, source['expected_domain']):
                raise ValueError('invalid source')
            old = {row['title']: row['rank'] for row in previous['items']} if previous and previous.get('provider') == provider else {}
            rows = []
            for rank, item in enumerate(items[:100], 1):
                title = str(item.get('title') or '').strip()
                if title:
                    rows.append({'title': title, 'url': item.get('url') or item.get('mobileUrl') or '', 'rank': rank,
                                 'delta': old[title] - rank if title in old else None, 'covers': cover_urls(item)})
            if not rows:
                raise ValueError('empty source')
            if not (os.getenv('RADAR_NEWSNOW_URL') or platforms.get('api_url')) and any(not row['covers'] for row in rows):
                add_topic_covers(rows)
            result = {'items': rows, 'timestamp': int(time.time()), 'checkedAt': datetime.now(timezone.utc).isoformat(),
                      'provider': provider, 'sourceCached': payload.get('status') == 'cache', 'warning': ''}
            temporary = SNAPSHOT.with_suffix('.tmp')
            temporary.write_text(json.dumps(result, ensure_ascii=False))
            temporary.replace(SNAPSHOT)
            last_error = ''
            return result
        except (OSError, TypeError, ValueError, KeyError, StopIteration):
            last_error = '当前抖音数据源未返回可用榜单。可稍后重试，或在本机配置获授权的 NewsNow 数据源。'
            if previous:
                return {**previous, 'warning': last_error}
            raise RuntimeError(last_error) from None


def xhs(action, keyword):
    routes = {'status': 'login/status', 'qr': 'login/qrcode', 'search': 'feeds/search'}
    token = (HOME / 'token').read_text().strip()
    url = 'http://127.0.0.1:18060/api/v1/' + routes[action]
    headers = {'Authorization': 'Bearer ' + token}
    if action == 'search':
        response = requests.post(url, headers=headers, json={'keyword': keyword}, timeout=75)
    else:
        response = requests.get(url, headers=headers, timeout=60)
    if not response.ok:
        raise RuntimeError('小红书未能完成请求。请检查登录状态和网络，再重试。')
    result = response.json()['data']
    if action != 'search':
        logged_in = result['is_logged_in']
        image = result.get('img', '')
        if action == 'qr' and not logged_in and not re.fullmatch(r'data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+', image):
            raise RuntimeError('未取得有效二维码，请重新获取。')
        return {'loggedIn': logged_in, 'image': image if action == 'qr' else ''}
    items = []
    for feed in result['feeds'] or []:
        note = feed.get('noteCard') or {}
        note_id = str(feed.get('id') or '')
        if not re.fullmatch(r'[A-Za-z0-9_-]+', note_id) or not note:
            continue
        link = 'https://www.xiaohongshu.com/explore/' + quote(note_id)
        if feed.get('xsecToken'):
            link += '?' + urlencode({'xsec_token': feed['xsecToken'], 'xsec_source': 'pc_search'})
        user = note.get('user') or {}
        items.append({'id': note_id, 'title': note.get('displayTitle') or '查看原笔记', 'author': user.get('nickname') or user.get('nickName') or '',
                      'likes': (note.get('interactInfo') or {}).get('likedCount', ''), 'url': link})
    return {'items': items}


topics = Topics(HOME, xhs)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        route = urlsplit(self.path)
        if self.headers.get('Host') != '127.0.0.1:18061' or self.headers.get('Origin') or self.headers.get('X-Bestall-Radar') != 'local':
            return self.reply(403, {'error': '仅允许本机工作台访问。'})
        try:
            if route.path == '/health':
                data = {'service': 'bestall-radar'}
            elif route.path == '/douyin':
                data = snapshot()
            elif route.path == '/douyin/rising':
                data = rising_snapshot()
            elif route.path == '/xhs/topics':
                data = topics.view(parse_qs(route.query).get('date', [None])[0])
            elif route.path == '/xhs/topics/config':
                length = int(self.headers.get('Content-Length', 0))
                if not 0 < length <= 2048:
                    return self.reply(400, {'error': '领域配置大小有误。'})
                try:
                    data = topics.save(json.loads(self.rfile.read(length)))
                except ValueError as error:
                    return self.reply(400, {'error': str(error)})
            elif route.path == '/xhs/topics/run':
                try:
                    topics.start(manual=True)
                    data = topics.view()
                except ValueError as error:
                    return self.reply(400, {'error': str(error)})
            elif route.path in ['/xhs/status', '/xhs/qr', '/xhs/search']:
                keyword = parse_qs(route.query).get('q', [''])[0].strip()
                if route.path.endswith('/search') and not 1 <= len(keyword) <= 80:
                    return self.reply(400, {'error': '请输入 1–80 字的关键词。'})
                data = xhs(route.path.rsplit('/', 1)[1], keyword)
            else:
                return self.reply(404, {'error': '未知功能。'})
            self.reply(200, data)
        except RuntimeError as error:
            self.reply(503, {'error': str(error)})
        except (OSError, ValueError, KeyError, TypeError):
            self.reply(503, {'error': '本机服务暂未就绪或上游不可用，请稍后重试。'})

    def reply(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 18061), Handler)
    threading.Thread(target=topics.schedule, daemon=True).start()
    server.serve_forever()
