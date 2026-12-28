import sys, time
sys.path.insert(0,'tests/functional')
from android_driver import Device
from PIL import Image
d=Device('emulator-5554')
d.launch(clear_data=False)
d.tab('Orders'); time.sleep(2.5)
node=d.scroll_find('LS-20261228-894E2A94', contains=True)
assert node, 'order missing'
d.tap_xy(node['cx'], node['cy']); time.sleep(3)
d.tap(text='Try payment again', contains=True, scroll=True)
assert d.wait_text('telebirr', timeout=15, exact=True), 'methods missing'
d.tap(text='telebirr', exact=True); time.sleep(0.4)
d.tap(text='Pay with Chapa', exact=True, scroll=True)
for i in range(20):
    time.sleep(3)
    n=d.dump()
    if d.handle_system_dialog(n):
        print(i,'dismissed ANR'); continue
    top=d.sh('dumpsys activity activities | grep -E "topResumedActivity" | head -1')
    texts=[x['text'] for x in n if x['text']]
    print(i,'top chrome=', 'chrome' in top, 'texts=', [t[:40] for t in texts][:12])
    if any('Pay using Test Mode' in t or 'Testing phone' in t for t in texts):
        print('CHAPA PAGE READY'); break
