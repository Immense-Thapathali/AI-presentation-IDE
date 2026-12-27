"""Run with Python 3 to redraw the Aizawa mark as a standalone SVG."""

from pathlib import Path
from random import Random


def blend(a, b, t):
    return [x + (y - x) * t for x, y in zip(a, b)]


def split(curve, t):
    a, b, c, d = curve
    ab, bc, cd = blend(a, b, t), blend(b, c, t), blend(c, d, t)
    left, right = blend(ab, bc, t), blend(bc, cd, t)
    point = blend(left, right, t)
    return [a, ab, left, point], [point, right, cd, d]


# Cubic guides in the reference image's coordinate system, starting at the crown.
core = [457, 662, 444, 662, 447, 645, 457, 645, 470, 645, 470, 662, 459, 662]
middle = [437, 803, 256, 803, 306, 465, 454, 465, 627, 465, 577, 746, 461, 746]
crown = [561, 977, 176, 877, 176, 244, 501, 244, 819, 244, 818, 836, 499, 836]
fold = [501, 244, 189, 244, 202, 996, 661, 996,
        910, 996, 1080, 685, 960, 408]
rim = [501, 244, 86, 298, 36, 1087, 594, 1087,
       921, 1087, 1100, 723, 974, 438]


def draw():
    rng = Random(1448)
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="146 215 900 900">',
           '<title>Aizawa attractor</title>',
           '<rect x="146" y="215" width="900" height="900" fill="black"/>',
           '<g fill="none" stroke="white" stroke-linecap="round">']

    def trail(points, width, opacity, start=0, end=1):
        pairs = list(zip(points[::2], points[1::2]))
        count = (len(pairs) - 1) // 3
        path = ''
        for i in range(count):
            lo, hi = max(0, start*count - i), min(1, end*count - i)
            if lo >= hi:
                continue
            curve, _ = split(pairs[3*i:3*i+4], hi)
            _, curve = split(curve, lo / hi)
            if not path:
                path = 'M%.1f %.1f' % tuple(curve[0])
            path += 'C' + ' '.join(f'{x:.1f} {y:.1f}' for x, y in curve[1:])
        svg.append(f'<path d="{path}" stroke-width="{width:.2f}" opacity="{opacity:.3f}"/>')

    for _ in range(210):
        t = rng.random()**.85
        p = blend(core, middle, t * 2) if t < .5 else blend(middle, crown, 2*t - 1)
        p = [v + rng.uniform(-5, 5) for v in p]
        x, y = p[-2:]
        p.extend([x - 210*t, y, x - 244*t, y - 310*t, x - 96*t, y - 376*t])
        trail(p, rng.uniform(.7, 1.9), .068 + .64*t**2, rng.uniform(0, .27), rng.uniform(.46, .98))

    for x, y, right, bottom in [
        (645,249,781,866), (720,305,793,879), (748,350,790,875),
        (744,365,786,864), (769,319,826,897), (818,549,818,886),
        (852,443,858,908), (854,322,911,944), (890,423,902,938),
        (862,611,862,922), (948,636,948,995), (938,650,938,984), (948,678,948,1009)
    ]:
        mid = max(y, 518)
        end = 520 + .65*(bottom - 866)
        p = [x, y, x + (right-x)*.7, y + (mid-y)*.28, right, mid - (mid-y)*.44, right, mid,
             right - max(0, y-518)*.29, mid + (bottom-mid)*.55, end + 162, bottom, end, bottom,
             340, bottom, 220, 732, 252, 502]
        trail(p, rng.uniform(1.4, 2.1), .87, 0, rng.uniform(.55, .92))

    for _ in range(140):
        t = rng.choice([rng.random()**2, 1-rng.random()**3])
        p = blend(fold, rim, t)
        p[1] += 56*t + rng.uniform(0, 90)*t
        p[3] += 95*t + rng.uniform(-80, 110)*t
        skew = rng.uniform(-100, 100)*t
        p[2] += skew
        p[4] += rng.uniform(-22, 22) - skew
        p[6] += rng.uniform(-70, 70)
        p[7] += rng.uniform(-12, 5)
        p[10] += rng.uniform(-55, 15)
        trail(p, rng.uniform(.9, 2.1), rng.uniform(.4, .9), rng.uniform(0, .14), rng.uniform(.64, 1))

    for _ in range(16):
        trail([472, 650, 538, 636 + rng.uniform(-12, 12), 623, 651, 683, 643],
              .8, .065, 0, rng.random())

    svg.append('</g><g fill="white">')
    for x, y in [(608,538), (676,640), (687,634), (719,542), (536,549),
                 (530,538), (562,625), (403,628), (348,711), (359,697),
                 (389,704), (416,702), (494,700), (580,692), (465,744),
                 (452,788), (391,795), (224,790), (400,908), (407,953),
                 (548,1066), (735,1059), (713,993), (786,970), (856,925),
                 (962,847), (966,701), (972,627), (1011,558), (748,350), (667,334)]:
        opacity = min(1, .24 + ((x-457)**2 + (y-653)**2)**.5 / 420)
        svg.append(f'<circle cx="{x}" cy="{y}" r="3.5" opacity="{opacity:.2f}"/>')
    svg.append('</g><g fill="none" stroke="#ff1825" stroke-linecap="round">')
    arc = [436, 629, 452, 612, 484, 627, 473, 653]
    trail(arc, 12, .09)
    for i in range(20):
        trail(arc, 7 - .22*i, 1 - .029*i, i/20, (i+1)/20)

    svg.extend(['</g>', '</svg>'])
    return '\n'.join(svg) + '\n'


if __name__ == '__main__':
    Path(__file__).with_name('aizawa.svg').write_text(draw(), encoding='utf-8')
