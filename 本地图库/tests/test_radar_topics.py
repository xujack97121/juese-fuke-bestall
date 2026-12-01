import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/radar'))
from topics import CHINA, Topics, likes_count, normalized_fields


class TopicsTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.home = Path(temporary.name)
        self.now = datetime(2026, 12, 1, 8, 58, tzinfo=CHINA)
        self.calls, self.failed = [], set()
        self.logged_in = True
        self.topics = Topics(self.home, self.fetch, lambda: self.now)

    def fetch(self, action, field):
        if action == 'status':
            return {'loggedIn': self.logged_in}
        self.calls.append(field)
        if field in self.failed:
            raise RuntimeError('offline')
        return {'items': [{'id': 'same', 'likes': '1.3万'}, {'id': field, 'likes': '200' if field == '穿搭' else '赞'}]}

    def wait(self):
        for _ in range(200):
            if not self.topics.view()['running']:
                return
            time.sleep(0.01)
        self.fail('collector did not finish')

    def test_daily_schedule_persistence_and_ranking(self):
        self.topics.start()
        self.topics.save(['穿搭', '咖啡', '穿搭'])
        self.assertEqual(self.calls, [])
        self.now += timedelta(minutes=2)
        self.topics.start(); self.wait()
        self.assertEqual(self.calls, ['穿搭', '咖啡'])
        self.assertEqual([item['id'] for item in self.topics.view()['items']], ['same', '穿搭', '咖啡'])
        self.assertEqual(self.topics.view()['items'][0]['fields'], ['穿搭', '咖啡'])
        self.topics = Topics(self.home, self.fetch, lambda: self.now)
        self.topics.start(); self.topics.start(manual=True)
        self.assertEqual(len(self.calls), 2)
        yesterday = self.now.date().isoformat()
        self.now += timedelta(days=1)
        self.topics.start(); self.wait()
        self.assertEqual(len(self.calls), 4)
        self.assertEqual(self.topics.view(yesterday)['missing'], [])
        self.topics.save([]); self.now += timedelta(days=1); self.topics.start()
        self.assertEqual(len(self.calls), 4)

    def test_partial_failure_login_and_config_changes(self):
        self.logged_in = False
        self.topics.save(['穿搭', '咖啡']); self.topics.start(manual=True); self.wait()
        self.assertIn('登录', self.topics.view()['warning']); self.assertEqual(self.calls, [])
        self.logged_in = True; self.failed.add('咖啡')
        self.topics.start(manual=True); self.wait()
        self.assertEqual(self.topics.view()['missing'], ['咖啡'])
        self.failed.clear(); self.topics.start(manual=True); self.wait()
        self.assertEqual(self.calls, ['穿搭', '咖啡', '咖啡']); self.assertEqual(self.topics.view()['warning'], '')
        self.topics.save(['咖啡']); self.assertEqual(self.topics.view()['items'][0]['fields'], ['咖啡'])

    def test_input_and_counts(self):
        for invalid in [None, '穿搭', [None], ['字' * 31], list('一二三四五六七')]:
            with self.assertRaises(ValueError):
                normalized_fields(invalid)
        self.assertEqual(normalized_fields(['', ' 穿搭', '穿搭 ']), ['穿搭'])
        self.assertEqual([likes_count(value) for value in ['1.2万+', '1,030', 0, '赞']], [12000, 1030, 0, None])


if __name__ == '__main__':
    unittest.main()
