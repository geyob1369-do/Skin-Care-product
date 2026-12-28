import sys, time
sys.path.insert(0,'tests/functional')
from android_driver import Device
from PIL import Image
d=Device('emulator-5554')
d.tap(text='Try again', exact=True, scroll=True)
print('telebirr chip?', d.wait_text('telebirr', timeout=15, exact=True) is not None)
d.tap(text='telebirr', exact=True)
time.sleep(0.5)
d.tap(text='Pay with Chapa', exact=True, scroll=True)
time.sleep(14)
print('TOP:', d.sh('dumpsys activity activities | grep -E "topResumedActivity" | head -1'))
p='C:/Users/Rinatoh/AppData/Local/Temp/probe-chapa.png'
d.screenshot(p); im=Image.open(p); im.thumbnail((420,930)); im.save('C:/Users/Rinatoh/AppData/Local/Temp/probe-chapa-s.png')
