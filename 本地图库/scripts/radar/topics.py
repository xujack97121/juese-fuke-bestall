import json
import os
import re
import threading
import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from tempfile import NamedTemporaryFile


CHINA = timezone(timedelta(hours=8))


def normalized_fields(values):
    if not isinstance(values, list) or any(not isinstance(value, str) for value in values):
        raise ValueError('关注领域必须是关键词列表。')
    fields = list(dict.fromkeys(value.strip() for value in values if value.strip()))
    if len(fields) > 6 or any(len(value) > 30 or not value.isprintable() for value in fields):
        raise ValueError('最多保存 6 个领域，每个领域为 1–30 个可见字符。')
    return fields


def likes_count(value):
    match = re.fullmatch(r'(\d{1,12}(?:\.\d{1,3})?)\s*([万千亿wk]?)\+?', str(value).strip().lower().replace(',', ''))
    if not match:
        return None
    units = {'': 1, '千': 1000, 'k': 1000, '万': 10000, 'w': 10000, '亿': 100000000}
    return int(Decimal(match[1]) * units[match[2]])


def rank(buckets, fields):
    found = {}
    for field in fields:
        for note in buckets.get(field, []):
            previous = found.get(note['id'])
            score = likes_count(note['likes'])
            matches = previous['fields'] if previous else []
            if field not in matches:
                matches.append(field)
            if previous is None or (score is not None and (previous['score'] is None or score > previous['score'])):
                found[note['id']] = {**note, 'score': score, 'fields': matches}
    return sorted(found.values(), key=lambda note: (note['score'] is None, -(note['score'] or 0), note['id']))[:30]


def load(path, default):
    return json.loads(path.read_text(encoding='utf8')) if path.exists() else default


def store(path, value):
    with NamedTemporaryFile(mode='w', dir=path.parent, encoding='utf8', delete=False) as target:
        try:
            json.dump(value, target, ensure_ascii=False, separators=(',', ':'))
            target.flush()
            os.replace(target.name, path)
        finally:
            if os.path.exists(target.name):
                os.unlink(target.name)


class Topics:
    def __init__(self, home, xhs, clock=lambda: datetime.now(CHINA)):
        self.home, self.xhs, self.clock = home, xhs, clock
        self.lock = threading.RLock()
        self.running = False
        self.current = ''

    def fields(self):
        return normalized_fields(load(self.home / 'topic-fields.json', []))

    def records(self):
        return load(self.home / 'topic-days.json', {})

    def save(self, values):
        fields = normalized_fields(values)
        with self.lock:
            if self.running:
                raise ValueError('正在采集，请在本轮结束后修改领域。')
            store(self.home / 'topic-fields.json', fields)
            self.start()
            return self.view()

    def view(self, date=None):
        with self.lock:
            today = self.clock().date().isoformat()
            fields, records = self.fields(), self.records()
            date = date or today
            record = records.get(date, {})
            wanted = fields if date == today else record.get('fields', [])
            buckets = record.get('buckets', {})
            return {'today': today, 'date': date, 'fields': fields, 'dates': sorted(records, reverse=True),
                    'wanted': wanted, 'missing': [field for field in wanted if field not in buckets],
                    'updated': record.get('updated', ''), 'running': self.running, 'current': self.current,
                    'warning': record.get('warning', '') if record.get('fields') == wanted else '', 'items': rank(buckets, wanted)}

    def start(self, manual=False):
        with self.lock:
            now = self.clock()
            if self.running or (not manual and now.hour < 9):
                return
            fields = self.fields()
            if not fields:
                if manual:
                    raise ValueError('请先保存关注领域。')
                return
            day = now.date().isoformat()
            records = self.records()
            record = records.setdefault(day, {'buckets': {}})
            pending = [field for field in fields if field not in record['buckets']]
            if not pending or (not manual and record.get('fields') == fields and now.timestamp() - record.get('attempt', 0) < 3600):
                return
            record.update(fields=fields, attempt=now.timestamp(), warning='')
            records = {key: records[key] for key in sorted(records, reverse=True)[:14]}
            store(self.home / 'topic-days.json', records)
            self.running = True
            threading.Thread(target=self.collect, args=(pending, records, record), daemon=True).start()

    def collect(self, pending, records, record):
        try:
            if self.xhs('status', '')['loggedIn'] is not True:
                raise RuntimeError('请扫码登录小红书后，点击「生成今日榜」。')
            failed = []
            for field in pending:
                with self.lock:
                    self.current = field
                try:
                    notes = self.xhs('search', field)['items'][:50]
                except (OSError, ValueError, RuntimeError, KeyError, TypeError):
                    failed.append(field)
                    continue
                with self.lock:
                    record['buckets'][field] = notes
                    record['updated'] = self.clock().isoformat(timespec='seconds')
                    store(self.home / 'topic-days.json', records)
            if failed:
                raise RuntimeError('未取得以下领域的数据：' + '、'.join(failed) + '。可点击「生成今日榜」补采。')
        except (OSError, ValueError, RuntimeError, KeyError, TypeError) as error:
            with self.lock:
                record['warning'] = str(error) if isinstance(error, RuntimeError) else '采集失败，请检查登录状态和本机雷达服务后重试。'
                store(self.home / 'topic-days.json', records)
        finally:
            with self.lock:
                self.current, self.running = '', False

    def schedule(self):
        while True:
            try:
                self.start()
            except (OSError, ValueError):
                pass
            time.sleep(60)
