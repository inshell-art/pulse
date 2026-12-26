import hashlib, json, sys, urllib.request, urllib.error
# Match browser requests to the lab gateway. smoke-public-access.py separately
# verifies public discovery using Python's unmodified default user agent.
opener = urllib.request.build_opener()
opener.addheaders = [('User-Agent', 'Mozilla/5.0 (Pulse site smoke test)')]
urllib.request.install_opener(opener)
base = sys.argv[1].rstrip('/') if len(sys.argv) > 1 else 'http://127.0.0.1:4173'
def get(path):
    with urllib.request.urlopen(base+path,timeout=20) as r:
        assert r.status==200
        return r.read()
def call(body,header=True):
    headers={'Content-Type':'application/json'}
    if header: headers['X-Pulse-Playground']='1'
    req=urllib.request.Request(base+'/api/call',data=json.dumps(body).encode(),headers=headers)
    with urllib.request.urlopen(req,timeout=25) as r: return json.load(r)
paths=['/', '/projects', '/projects/', '/app.js', '/playground.js', '/projects.js', '/agent.js', '/styles.css', '/favicon.svg', '/robots.txt', '/projects.json', '/docs/agent-index.json', '/docs/agent-prompt.txt', '/docs/pulse.md', '/docs/playground.md', '/docs/calibration-v2.md']
pages={path:get(path) for path in paths}
assert all(pages.values())
index=json.loads(pages['/docs/agent-index.json'])
assert index['schema']=='pulse.public-knowledge-index/v1'
assert index['answerPolicy']['forbidStateChanges']
for entry in index['documents']+index['projectContext']:
    if entry['url'].startswith('/'):
        assert hashlib.sha256(pages[entry['url']]).hexdigest()==entry['sha256']
for path in ['/docs/agent-index.json', '/docs/agent-prompt.txt', '/docs/pulse.md', '/docs/playground.md', '/docs/calibration-v2.md']:
    with urllib.request.urlopen(urllib.request.Request(base+path,method='HEAD'),timeout=20) as r:
        assert r.status==200 and r.read()==b''
status=json.loads(get('/api/status'))
assert status == dict(verified=True, network='Ethereum Sepolia', chainId=11155111, version='2.0.0',
                      address='0x8aB06DDE94897891C17723C893e8E8856Ee6eD28',
                      runtimeCodeHash='0x4516fcd2ad8974da669601947671be29c3e61b6fa39d30a40d662062efc347e9')
# The two paid visits in the frozen V2 release's second history, in ticks.
config=dict(initAsk='1000', initFloor='100', k='10000', pts='100', premiumCap='100', floorCap='100')
state=call({'function':'initialize','config':config,'startTime':'0'})['state']
assert state==dict(openingAsk='1000', floorPrice='100', previousPayment='0', epochStart='0')
for timestamp,ask,premium,increase,opening,floor in [
    ('12','532','92','0','624','100'),
    ('72','226','98','55','324','155')
]:
    args=dict(config=config, state=state, timestamp=timestamp)
    assert call({'function':'quote',**args})=={'ask':ask}
    sale=call({'function':'advance',**args})
    state=dict(openingAsk=opening, floorPrice=floor, previousPayment=ask, epochStart=timestamp)
    assert sale==dict(ask=ask, premium=premium, floorIncrease=increase, nextState=state)
invalid=[
    ({},False,403),
    ({'function':'initialize','config':{**config,'k':'-1'},'startTime':'0'},True,400),
    ({'function':'initialize','config':{**config,'initAsk':str(2**128)},'startTime':'0'},True,400),
    ({'function':'sendTransaction','config':config},True,400)
]
for body,header,expected in invalid:
    try: call(body,header);raise AssertionError('Unexpected acceptance')
    except urllib.error.HTTPError as e:
        assert e.code==expected
        text=e.read().decode();assert 'https://' not in text
print(f'PASS: {len(paths)} site routes; agent document digests and HEAD; verified V2 Sepolia identity; initialize and two quote/advance visits; {len(invalid)} invalid-request checks.')
