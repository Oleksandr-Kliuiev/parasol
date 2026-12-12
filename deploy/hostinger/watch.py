#!/usr/bin/env python3
"""Read-only host checks. The exit code and redacted JSON are suitable for a systemd or Atera monitor."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / 'tools'))
from common import Stack


def recent(path, name, now):
    try:
        record = json.loads((path / name).read_text())
        if name == 'restore-proof.json':
            stamp = record['verifiedAt']
        else:
            if record['status'] != 'ok':
                return False
            stamp = record['finishedAt']
        age = (now - datetime.fromisoformat(stamp)).total_seconds()
        return 0 <= age <= {'backup-status.json': 36, 'check-status.json': 192,
                            'restore-proof.json': 744}[name] * 3600
    except (OSError, KeyError, TypeError, ValueError, OverflowError):
        return False


def offsite_configured(path):
    directory = path / 'backup'
    try:
        if directory.is_symlink():
            return False
        for name in ('password', 'id_ed25519', 'known_hosts', 'ssh_config', 'repository'):
            file = directory / name
            if file.is_symlink() or not file.is_file() or not file.stat().st_size:
                return False
            if name in ('password', 'id_ed25519') and file.stat().st_mode & 0o077:
                return False
        repository = (directory / 'repository').read_text().strip()
        config = (directory / 'ssh_config').read_text()
        return (repository.startswith('sftp:') and 'REPLACE' not in repository + config
                and 'StrictHostKeyChecking yes' in config and 'BatchMode yes' in config)
    except (OSError, ValueError):
        return False


def services(stack):
    # Compose may emit either JSON lines or an array. Never include raw container details in output.
    raw = stack.compose('ps', '-a', '--format', 'json').decode().strip()
    rows = json.loads(raw) if raw.startswith('[') else [json.loads(s) for s in raw.splitlines()]
    result = {}
    for name in ('crm-web', 'crm-worker', 'sql', 'caddy'):
        matching = [v for v in rows if v.get('Service') == name]
        result[name] = len(matching) == 1 and matching[0].get('State') == 'running' and (
            name == 'caddy' or matching[0].get('Health') == 'healthy')
    return result


def inspect_host(stack, now, disk, load_per_cpu):
    checks = {'offsiteFiles': offsite_configured(stack.path),
              'recentBackup': recent(stack.path, 'backup-status.json', now),
              'fullRead': recent(stack.path, 'check-status.json', now),
              'restoreDrill': recent(stack.path, 'restore-proof.json', now),
              'freeSpace': disk.free >= max(6 * 1024 ** 3, disk.total * 0.10),
              'load': load_per_cpu < 1.5}
    try:
        checks.update(services(stack))
    except (OSError, RuntimeError, ValueError, AttributeError, TypeError):
        checks['containerCheck'] = False
    return {'status': 'ok' if all(checks.values()) else 'attention',
            'freeMiB': disk.free // (1024 ** 2), 'load15PerCpu': round(load_per_cpu, 2),
            'failures': [name for name, ok in checks.items() if not ok]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state', required=True)
    args = parser.parse_args()
    try:
        stack = Stack(args.state)
        # Don't count the planned stop of the writers during a backup as a failed application.
        with stack.lock():
            report = inspect_host(stack, datetime.now(timezone.utc), shutil.disk_usage(stack.path),
                                  os.getloadavg()[2] / (os.cpu_count() or 1))
    except BlockingIOError:
        report = {'status': 'busy', 'failures': ['operationInProgress']}
    except Exception:
        report = {'status': 'unknown', 'failures': ['hostCheck']}
    print(json.dumps(report))
    return {'ok': 0, 'attention': 1, 'busy': 2, 'unknown': 3}[report['status']]


if __name__ == '__main__':
    raise SystemExit(main())
