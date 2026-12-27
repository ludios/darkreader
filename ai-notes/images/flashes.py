# Used by flashes.mjs: looks at the file of Xvfb's screen every 4 ms until the input ends, and lists the images that
# got much lighter than they were at the start.
import json, mmap, struct, sys, threading, time
import numpy as np

path, width, height, rects = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), json.loads(sys.argv[4])
with open(path, 'rb') as file:
    data = mmap.mmap(file.fileno(), 0, prot=mmap.PROT_READ)
# The format is XWD: a header, a color table, and the pixels
header = struct.unpack('>25I', data[:100])
row_size = header[12]
rows = np.frombuffer(data, np.uint8, row_size * height, header[0] + header[19] * 12).reshape(height, row_size)
green = rows[:, :width * 4].reshape(height, width, 4)[:, :, 1]

regions = [green[int(y):int(y + h), int(x):int(x + w)] for x, y, w, h in rects]
start = [region.astype(np.int16) for region in regions]
flashes = [[] for _ in regions]
thread = threading.Thread(target=sys.stdin.read, daemon=True)
thread.start()
while thread.is_alive():
    now = time.monotonic() * 1000
    for region, before, times in zip(regions, start, flashes):
        is_white = np.mean(region - before > 100) > 0.1
        if is_white and (not times or times[-1][1]):
            times.append([now, None])
        elif not is_white and times and not times[-1][1]:
            times[-1][1] = now
    time.sleep(0.004)

for (x, y, *_), times in zip(rects, flashes):
    for begin, end in times:
        # The analysis can reject the larger version
        print(f'Image at {x:.0f},{y:.0f}:', f'white for {end - begin:.0f} ms' if end else 'stays white')
count = sum(end is not None for times in flashes for _, end in times)
print(f'{len(rects)} changed images, {count} flashes')
sys.exit(1 if count or not rects else 0)
