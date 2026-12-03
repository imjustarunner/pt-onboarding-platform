"""Classify unchanged membership guards only after actual HTTP403 evidence."""
from pathlib import Path
import datetime, json, subprocess
from urllib.parse import urlsplit
out = Path(__file__).parent
read = lambda name: json.loads((out / name).read_text())
receipt = read('release-receipt.json')
sha = receipt['candidateCommit']
cases = [
    {'name': 'meeting-list-current-membership', 'path': 'backend/src/services/myMeetings.service.js',
     'message': 'Meeting not found or you did not attend it', 'timestamp': '2026-12-03T06:13:23.767915Z',
     'route': '/api/team-meetings/my-meetings', 'statusSource': "{ status: 403 }",
     'frames': ['src/services/myMeetings.service.js:52:60', 'src/controllers/myMeetings.controller.js:3:55']},
    {'name': 'manual-meeting-current-membership', 'path': 'backend/src/services/manualMeetingLog.service.js',
     'message': 'Current agency membership is required.', 'timestamp': '2026-12-03T06:13:23.737862Z',
     'route': '/api/team-meetings/manual-log/options', 'statusSource': "throw fail(403,'Current agency membership is required.')",
     'frames': ['src/services/manualMeetingLog.service.js:22:66', 'src/controllers/manualMeetingLog.controller.js:7:14']}
]
guards = read('monitor-guard-review.json')
evidence = []
for case in cases:
    blob = subprocess.check_output(['git', 'rev-parse', sha + ':' + case['path']], text=True).strip()
    before = subprocess.check_output(['git', 'rev-parse', receipt['baselineProductionCommit'] + ':' + case['path']], text=True).strip()
    assert blob == before
    source = subprocess.check_output(['git', 'show', sha + ':' + case['path']], text=True)
    assert case['message'] in source and case['statusSource'] in source
    when = datetime.datetime.fromisoformat(case['timestamp'].replace('Z', '+00:00'))
    query = 'resource.type="cloud_run_revision" AND resource.labels.revision_name="onboarding-backend-g47042606418a1" AND timestamp>=' + json.dumps((when-datetime.timedelta(seconds=2)).isoformat()) + ' AND timestamp<=' + json.dumps((when+datetime.timedelta(seconds=3)).isoformat()) + ' AND httpRequest.status>=400'
    process = subprocess.run(['gcloud', 'logging', 'read', query, '--project=ptonboard-dev', '--limit=100',
        '--format=json(timestamp,httpRequest.status,httpRequest.requestMethod,httpRequest.requestUrl,httpRequest.latency)'], capture_output=True, text=True)
    assert process.returncode == 0, 'HTTP status evidence unavailable'
    matches = [row for row in json.loads(process.stdout)
               if urlsplit(row.get('httpRequest', {}).get('requestUrl', '')).path == case['route']]
    assert len(matches) == 1
    row = matches[0]
    assert row['httpRequest']['status'] == 403 and row['httpRequest']['requestMethod'] == 'GET'
    latency = float(row['httpRequest']['latency'].removesuffix('s'))
    request_start = datetime.datetime.fromisoformat(row['timestamp'].replace('Z', '+00:00'))
    assert abs((request_start + datetime.timedelta(seconds=latency) - when).total_seconds()) < 1
    proof = {'name': case['name'], 'errorTimestamp': case['timestamp'], 'httpStatus': 403,
             'requestTimestamp': row['timestamp'], 'latencySeconds': latency, 'exactEndpointMatched': True,
             'sourcePath': case['path'], 'sourceBlob': blob, 'sourceUnchangedFromVerifiedBaseline': True,
             'privateUrlsOrIdentifiersExported': False}
    evidence.append(proof)
    assert not any(g['name'] == case['name'] for g in guards['retainedUnchangedSourceGuards'])
    guards['retainedUnchangedSourceGuards'].append({
        'name': case['name'], 'path': case['path'], 'message': case['message'], 'status': 403,
        'statusSource': case['statusSource'], 'unchangedSourceBlob': blob, 'priorReleaseSourceBlob': before,
        'currentGuardMessageAndStatusVerified': True, 'denialContextIdenticalToBaseline': True,
        'requiredLogMarkers': [case['message'], *case['frames']],
        'reviewedOccurrenceTimestamp': case['timestamp'], 'actualHttpEvidence': 'membership-denial-http-evidence.json',
        'classificationScope': 'Exact unchanged-source membership guard message and stack. Every HTTP5xx remains independently blocking.'})
guards['reviewedAt'] = datetime.datetime.now(datetime.timezone.utc).isoformat()
(out / 'monitor-guard-review.json').write_text(json.dumps(guards, indent=2) + '\n')
(out / 'membership-denial-http-evidence.json').write_text(json.dumps({
    'verifiedAt': guards['reviewedAt'], 'releaseCommit': sha, 'sourceAndActualHttp403Verified': True,
    'originalFailedVerificationRun': 47048128666, 'originalObservationStart': read('expected-observation-start.json')['startedAt'],
    'originalObservationReset': False, 'allHttp5xxRemainBlocking': True, 'cases': evidence}, indent=2) + '\n')
print(json.dumps({'expectedMembershipDenialsVerified': len(evidence), 'actualHttpStatuses': [403,403],
                  'sourceUnchanged': True, 'allHttp5xxStillBlocking': True}))
