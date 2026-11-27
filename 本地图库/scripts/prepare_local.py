import argparse
import csv
import hashlib
import json
import os
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT.parent / '图库素材'
HOST = 'ai-pose-gallery.anhao.app'
MIRRORS = {'ai-costume-anime-gallery.pages.dev', 'charadb-2fi.pages.dev'}
DATASETS = {'pose': '动作姿势库', 'portrait': '人像颜值库', 'costume': '服装穿搭库',
            'costume-shisei': '服装穿搭库', 'costume-anime': '服装穿搭库', 'costume-gia-anime': '服装穿搭库'}


def local_url(url):
    parsed = urlsplit(url)
    if not parsed.scheme and not parsed.netloc:
        return parsed.path.lstrip('/')
    if parsed.scheme != 'https' or parsed.hostname not in MIRRORS | {HOST}:
        raise ValueError(f'不支持的图片来源：{url}')
    path = parsed.path.lstrip('/')
    if parsed.hostname != HOST:
        prefix = 'thumbs' if path.startswith(('thumb/', 'thumbs/')) else 'img'
        path = f'{prefix}/mirror/{parsed.hostname}/{path}'
    return path


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix('.new')
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    temp.replace(path)


def prepare(verify):
    files = defaultdict(dict)
    counts = Counter()
    with (ARCHIVE / '素材索引.csv').open(encoding='utf-8-sig', newline='') as handle:
        for row in csv.DictReader(handle):
            if row['状态'] != '已校验':
                continue
            source = (ARCHIVE / row['本地路径']).resolve()
            remote = local_url(row['图片网址'])
            if not source.is_relative_to(ARCHIVE) or not remote.startswith(('thumbs/', 'img/')) or '..' in Path(remote).parts:
                raise ValueError('索引路径异常：' + remote)
            if source.stat().st_size != int(row['字节数']) or (verify and hashlib.sha256(source.read_bytes()).hexdigest() != row['SHA256']):
                raise ValueError(f'文件校验失败：{source}')
            target = ROOT / remote
            target.parent.mkdir(parents=True, exist_ok=True)
            if not target.exists():
                os.link(source, target)
            elif not target.samefile(source):
                raise ValueError(f'已有不同文件，未覆盖：{target}')
            files[row['图库'], row['编号']][remote] = row['版本']
            counts[row['图库']] += 1

    stage = ROOT / 'local-data'
    index = []
    for dataset, library in DATASETS.items():
        filename = dataset + '-zh.json'
        installed = []
        for item in json.loads((ROOT / 'data' / filename).read_text(encoding='utf-8')):
            key = library, item['id']
            if key not in files:
                continue
            for view in [item, *item.get('views', [])]:
                for field in ('缩略图', '预览图', '原图'):
                    if field in view:
                        path = local_url(view[field])
                        if path not in files[key]:
                            raise ValueError(f'未匹配到文件：{item["id"]} {field}: {path}')
                        view[field] = path
            installed.append(item)
            index.append({'library': library, 'id': item['id'], 'name': item.get('姿势名称') or item.get('服装名称') or item.get('发型名称'),
                          'category': item.get('分类') or item.get('分区'), 'files': [{'kind': kind, 'url': '/' + path} for path, kind in files[key].items()]})
        write_json(stage / filename, installed)
    if len(index) != len(files):
        raise ValueError('中文元数据与素材编号不完全匹配')
    write_json(stage / 'catalog.json', index)
    stats = {'items': dict(Counter(entry['library'] for entry in index)), 'files': dict(counts), 'totalFiles': sum(counts.values())}
    write_json(stage / 'stats.json', stats)
    print('本地索引已就绪：', stats)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--verify', action='store_true', help='额外校验所有图片 SHA-256')
    prepare(parser.parse_args().verify)
