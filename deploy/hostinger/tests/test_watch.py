from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from watch import inspect_host


class WatchTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name)
        self.backup = self.path / 'backup'
        self.backup.mkdir()
        for name, text in [('id_ed25519', 'synthetic'), ('known_hosts', 'example.invalid'),
                           ('password', 'synthetic'), ('repository', 'sftp:backup-host:/parasol'),
                           ('ssh_config', 'StrictHostKeyChecking yes\nBatchMode yes\n')]:
            (self.backup / name).write_text(text)
            (self.backup / name).chmod(0o600)
        self.now = datetime.now(timezone.utc)
        for name in ('backup-status', 'check-status', 'restore-proof'):
            (self.path / (name + '.json')).write_text(json.dumps({
                'status': 'ok', 'verifiedAt': self.now.isoformat(), 'finishedAt': self.now.isoformat()}))
        self.rows = [dict(Service=s, Health='healthy', State='running') for s in ('sql', 'caddy', 'crm-web', 'crm-worker')]
        self.stack = SimpleNamespace(path=self.path, compose=lambda *_: json.dumps(self.rows).encode())

    def report(self, free=12, load=1):
        return inspect_host(self.stack, self.now, SimpleNamespace(free=free << 30, total=98 << 30), load)

    def test_all_services_and_both_compose_formats(self):
        self.assertEqual(self.report()['status'], 'ok')
        self.stack.compose = lambda *_: '\n'.join(map(json.dumps, self.rows)).encode()
        self.assertEqual(self.report()['failures'], [])
        self.rows[3]['Health'] = 'starting'
        self.rows.pop(0)
        self.assertCountEqual(self.report()['failures'], ['sql', 'crm-worker'])

    def test_checks_are_independent_and_private(self):
        self.stack.compose = lambda *_: b'synthetic-private-output'
        (self.backup / 'password').chmod(0o644)
        (self.path / 'check-status.json').write_text('{')
        (self.path / 'backup-status.json').write_text('{"status":"failed"}')
        report = self.report(9, 2)
        self.assertEqual(report['failures'], ['offsiteFiles', 'recentBackup', 'fullRead', 'freeSpace', 'load', 'containerCheck'])
        self.assertNotIn('synthetic', str(report))

    def test_stale_and_future_evidence_never_count(self):
        for hours in (-1, 745):
            when = (self.now - timedelta(hours=hours)).isoformat()
            (self.path / 'restore-proof.json').write_text(json.dumps({'verifiedAt': when}))
            self.assertEqual(self.report()['failures'], ['restoreDrill'])
