"""Read release API metadata with the existing repository credential in memory."""
from pathlib import Path
import json
import os
import re
import subprocess

_token = None


def read_json(url):
    global _token
    assert url.startswith('https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/')
    if _token is None:
        _token = os.environ.get('GITHUB_TOKEN', '')
        assert _token and not any(char in _token for char in '\r\n'), 'Established CI repository credential unavailable'
    response = subprocess.run(
        ['curl', '--fail', '--silent', '--show-error', '--connect-timeout', '8', '--max-time', '25',
         '-H', '@-', '-H', 'Accept: application/vnd.github+json', '-H', 'Cache-Control: no-cache', url],
        input='Authorization: Bearer ' + _token + '\n', capture_output=True, text=True,
    )
    if response.returncode:
        status = re.search(r'returned error: (\d+)', response.stderr)
        raise RuntimeError('GitHub metadata read pending: HTTP ' + (status.group(1) if status else 'unavailable'))
    return json.loads(response.stdout)
