# Used by flashes.mjs: collects the frames that Xvfb writes to a file, until the positions of the changed images
# arrive as JSON. Then it lists the images that got much lighter again after they had become dark.
import json, mmap, struct, sys, threading, time
import numpy as np

path, width, height = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
with open(path, 'rb') as file:
    data = mmap.mmap(file.fileno(), 0, prot=mmap.PROT_READ)
# The format is XWD: a header, a color table, and the pixels
header = struct.unpack('>25I', data[:100])
row_size = header[12]
rows = np.frombuffer(data, np.uint8, row_size * height, header[0] + header[19] * 12).reshape(height, row_size)
green = rows[:, :width * 4].reshape(height, width, 4)[::2, ::2, 1]

rects = []
thread = threading.Thread(target=lambda: rects.extend(json.load(sys.stdin)), daemon=True)
thread.start()
frames, times = [], []
while thread.is_alive():
    frame = green.copy()
    if not frames or not np.array_equal(frame, frames[-1]):
        frames.append(frame)
        times.append(time.time() * 1000)
    time.sleep(0.004)

frames = np.array(frames, dtype=np.int16)
count = 0
for left, top, w, h in rects:
    x, y = int(left / 2) + 4, int(top / 2) + 4
    means = frames[:, y:y + int(h / 2) - 8, x:x + int(w / 2) - 8].mean(axis=(1, 2))
    darkest, flash = None, None
    for mean, moment in zip(means, times):
        if flash is None and darkest is not None and mean > darkest + 40:
            flash = moment
        elif flash is not None and mean < darkest + 25:
            print(f'Image at {left:.0f},{top:.0f}: white for {moment - flash:.0f} ms')
            count, flash = count + 1, None
        # Only the dark background is darker, before the image is loaded
        elif flash is None and mean > 45:
            darkest = mean if darkest is None else min(darkest, mean)
print(f'{len(rects)} changed images, {count} flashes')
sys.exit(1 if count or not rects else 0)
