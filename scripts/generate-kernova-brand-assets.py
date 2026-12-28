#!/usr/bin/env python3
"""Kernova Slides brand kit generator.

Usage:    python3 scripts/generate-kernova-brand-assets.py [output_dir]
          (default: brand/; pass frontend/public to refresh application assets)
Requires: Python 3.9+, Pillow (pip install pillow), rsvg-convert
          (apt install librsvg2-bin | brew install librsvg)
The logo is the surface z = C(x^2 + y^2). Lettering is Inter Display (SIL OFL),
stored as outlines below, so no fonts are needed.
"""
import os, re, shutil, subprocess, sys
from PIL import Image

if not shutil.which('rsvg-convert'):
    sys.exit('rsvg-convert not found: install librsvg (see the top of this file).')
OUT = sys.argv[1] if len(sys.argv) > 1 else 'brand'

# ---- geometry and artwork ----
import math

C, A, N = 0.865, math.radians(23.1), 64
CA, SA, R2 = math.cos(A), math.sin(A), math.sqrt(2)
V0 = SA/(2*C*CA)                                  # where the front shell turns under
T = V0*R2 - 1
TOP, BOTTOM = 2*C*CA + R2*SA, C*CA*V0*V0 - V0*SA
MID = (TOP + BOTTOM)/2

def paths(width, cx=512, cy=512):
    k = width/(2*R2)
    def pt(x, y):
        u, v = (x-y)/R2, (x+y)/R2
        return f"{cx+u*k:.2f},{cy-(C*(x*x+y*y)*CA - v*SA - MID)*k:.2f}"
    def run(f, a, b):
        return [pt(*f(a+(b-a)*i/N)) for i in range(N+1)]
    d = lambda p, z=True: "M" + " L".join(p) + ("Z" if z else "")
    inner = (run(lambda t: (-1, t), 1, -1) + run(lambda t: (t, -1), -1, 1)
             + run(lambda t: (1, t), -1, 1) + run(lambda t: (t, 1), 1, -1))
    lip = run(lambda t: (t, 1), T, 1) + run(lambda t: (1, t), 1, T)[1:]
    um = R2 - V0
    under = run(lambda u: ((V0+u)/R2, (V0-u)/R2), um, -um)
    back = run(lambda t: (-1, t), 1, -1) + run(lambda t: (t, -1), -1, 1)[1:]
    grid = []
    for i in range(1, 10):
        t = -1 + i/5
        grid += [d(run(lambda s: (t, s), -1, 1), False), d(run(lambda s: (s, t), -1, 1), False)]
    return d(inner), d(lip + under[1:]), d(lip, False), d(back, False), grid

def grad(i, stops, x1, y1, x2, y2):
    s = "".join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops)
    return f'<linearGradient id="{i}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">{s}</linearGradient>'

def spot(i, color, cx, cy, r, a):
    return (f'<radialGradient id="{i}" cx="{cx}" cy="{cy}" r="{r}"><stop offset="0" stop-color="{color}" stop-opacity="{a}"/>'
            f'<stop offset="1" stop-color="{color}" stop-opacity="0"/></radialGradient>')

def mark(theme="dark", width=840):
    """Full-detail artwork on a transparent 1024 canvas."""
    dark = theme == "dark"
    inner, front, lip, back, grid = paths(width)
    defs = (grad("in", [(0, "#3dbb80"), (.3, "#48b294"), (.5, "#38b0b8"), (.75, "#35a9da"), (1, "#1fb4ea")], 0, 0, 1, 0)
            + grad("fr", [(0, "#62e29a"), (.35, "#30c2a6"), (.62, "#2db2bd"), (1, "#2c78bc")], 0, .2, 1, .75)
            + grad("shade", [(0, "#ffffff00"), (.55, "#0a3a5000"), (1, "#0a3a5070")], 0, 0, 0, 1)
            + grad("lip", [(0, "#7dffc4"), (.25, "#d9fff6"), (.5, "#a9fff4"), (1, "#27e6f5")], 0, 0, 1, 0)
            + spot("deep", "#0c4a63", .5, .85, .5, .38) + spot("mint", "#9fe8b8", .45, .12, .34, .55)
            + spot("sky", "#74c6ff", .73, .6, .28, .85) + spot("navy", "#2a5c9c", .76, .7, .42, .75) + spot("gloss", "#bffcf2", .5, .1, .5, .45)
            + f'<clipPath id="bowl"><path d="{inner}"/></clipPath>'
            + f'<clipPath id="all"><path d="{inner}"/><path d="{front}"/></clipPath>')
    lines = "".join(f'<path d="{g}"/>' for g in grid)
    glow = "".join(f'<path d="{lip}" stroke-width="{w}" stroke-opacity="{o}"/>' for w, o in ((18, .07), (11, .14), (6, .28))) if dark else ""
    fill = lambda d, f: f'<path d="{d}" fill="url(#{f})"/>'
    return (f"<defs>{defs}</defs>" + "".join(fill(inner, f) for f in ("in", "mint", "sky", "deep"))
            + f'<g clip-path="url(#bowl)" fill="none" stroke="#e4fffb" stroke-width="2.6" stroke-opacity=".5">{lines}</g>'
            + f'<path d="{back}" fill="none" stroke="#d5fff6" stroke-width="2.2" stroke-opacity=".75"/>'
            + "".join(fill(front, f) for f in ("fr", "shade", "navy", "gloss"))
            + f'<g clip-path="url(#all)" fill="none" stroke="url(#lip)" stroke-linejoin="round">{glow}<path d="{lip}" stroke-width="3.2"/></g>')

def small(theme="dark", width=880):
    """Two flat shapes and a gap, for 48 px and below."""
    inner, front, lip, _, _ = paths(width)
    gap = "#000000" if theme == "dark" else "#ffffff"
    return ("<defs>" + grad("a", [(0, "#1f9e6b"), (1, "#1784c4")], 0, 0, 1, 0)
            + grad("b", [(0, "#6ff0ad"), (1, "#35c8f5")], 0, 0, 1, 0)
            + f'<clipPath id="c"><path d="{inner}"/></clipPath></defs>'
            + f'<path d="{inner}" fill="url(#a)"/><path d="{front}" fill="url(#b)"/>'
            + f'<g clip-path="url(#c)"><path d="{lip}" fill="none" stroke="{gap}" stroke-width="56" stroke-linejoin="round"/></g>')


# ---- lettering outlines ----
GLYPHS = {'Bold': {'upm': 2048, 'g': {' ': [439, ''], 'K': [1404, 'M111 0H419V410L616 639L1037 0H1392L819 846L1377 1490H1008L640 1060C566 971 492 883 419 795V1490H111Z'], 'S': [1336, 'M675 -24C1042 -24 1266 153 1266 440C1266 664 1125 795 807 862L664 893C481 933 407 984 407 1076C407 1185 514 1261 666 1261C826 1261 931 1174 942 1033H1230C1221 1333 1008 1514 665 1514C326 1514 99 1332 99 1061C99 848 242 711 537 647L694 613C883 572 961 516 961 420C961 304 848 229 677 229C486 229 371 325 367 489H70C70 165 293 -24 675 -24Z'], 'a': [1132, 'M427 -18C589 -18 680 46 736 149H740V0H1028V716C1028 942 862 1078 573 1078C283 1078 111 940 98 722H375C382 803 454 859 564 859C672 859 737 805 737 727V720C737 652 669 643 476 624C256 604 64 536 64 298C64 87 216 -18 427 -18ZM509 187C410 187 346 231 346 306C346 390 426 429 527 444C622 459 705 473 739 492V386C739 272 651 187 509 187Z'], 'd': [1224, 'M515 -22C654 -22 767 39 828 162H829V0H1119V1490H825V910H824C756 1024 650 1078 513 1078C243 1078 58 853 58 529C58 198 239 -22 515 -22ZM591 218C448 218 355 331 355 529C355 727 448 840 591 840C740 840 839 717 839 529C839 340 740 218 591 218Z'], 'e': [1150, 'M586 -24C842 -24 1046 122 1085 332H816C789 250 710 197 595 197C440 197 350 298 345 454H1096V533C1096 855 887 1080 576 1080C273 1080 58 849 58 527C58 206 266 -24 586 -24ZM347 642C363 774 450 856 582 856C715 856 803 774 818 642Z'], 'i': [503, 'M104 0H399V1056H104ZM251 1189C348 1189 419 1256 419 1346C419 1436 348 1503 251 1503C154 1503 83 1436 83 1346C83 1256 154 1189 251 1189Z'], 'l': [503, 'M399 1490H104V0H399Z'], 'n': [1199, 'M399 587C399 751 484 824 606 824C729 824 800 749 800 607V0H1094V661C1094 928 949 1078 724 1078C572 1078 465 1010 394 890V1056H104V0H399Z'], 'o': [1189, 'M594 -24C915 -24 1131 196 1131 527C1131 858 915 1080 594 1080C274 1080 58 858 58 527C58 196 274 -24 594 -24ZM594 215C451 215 355 331 355 527C355 724 452 841 594 841C737 841 834 724 834 527C834 331 738 215 594 215Z'], 'r': [764, 'M104 0H399V572C399 731 488 815 609 815C659 815 714 811 736 810V1061C712 1062 683 1063 649 1063C510 1063 430 1003 391 876H388V1056H104Z'], 's': [1065, 'M543 -26C819 -26 1011 112 1011 323C1011 478 913 570 700 612L500 651C419 668 372 703 372 757C372 820 433 869 534 869C638 869 710 806 712 721H985C979 941 799 1078 526 1078C251 1078 78 946 78 746C78 582 187 478 392 438L577 402C663 385 714 352 714 296C714 231 647 185 538 185C423 185 355 240 344 332H54C72 105 269 -26 543 -26Z'], 'v': [1134, 'M403 0H731L1123 1056H817L645 534C620 451 595 367 571 284C547 367 522 451 495 534L321 1056H12Z']}}, 'Regular': {'upm': 2048, 'g': {' ': [512, ''], '.': [450, 'M225 -17C295 -17 350 38 350 108C350 178 295 233 225 233C155 233 100 178 100 108C100 38 155 -17 225 -17Z'], 'F': [1135, 'M148 0H328V683H1025V843H328V1330H1085V1490H148Z'], 'S': [1258, 'M640 -24C964 -24 1180 151 1180 410C1180 618 1044 746 754 818L585 860C369 914 286 981 286 1097C286 1245 423 1349 616 1349C818 1349 949 1236 960 1050H1138C1130 1336 932 1514 622 1514C311 1514 108 1345 108 1088C108 885 234 767 538 692L705 651C920 598 1000 526 1000 402C1000 242 857 140 640 140C401 140 262 267 262 480H78C78 170 296 -24 640 -24Z'], 'a': [1060, 'M448 -16C640 -16 723 74 762 150H766V0H934V728C934 937 778 1076 532 1076C282 1076 111 933 102 740H275C283 845 385 926 532 926C680 926 766 843 766 728V718C766 637 701 645 500 618C288 590 80 546 80 304C80 93 238 -16 448 -16ZM472 136C337 136 254 195 254 294C254 413 370 455 492 472C613 489 740 508 766 532V400C766 262 680 136 472 136Z'], 'c': [1071, 'M562 -24C800 -24 978 136 1007 344H832C799 215 720 130 562 130C362 130 244 286 244 526C244 768 363 926 562 926C718 926 810 836 835 712H1007C978 925 802 1080 562 1080C269 1080 72 850 72 526C72 204 269 -24 562 -24Z'], 'd': [1158, 'M530 -20C667 -20 788 38 864 160H866V0H1032V1490H862V900H860C792 1018 667 1076 530 1076C255 1076 72 854 72 528C72 203 255 -20 530 -20ZM556 133C373 133 244 269 244 528C244 787 373 924 556 924C752 924 876 767 876 528C876 289 752 133 556 133Z'], 'e': [1098, 'M562 -24C792 -24 972 114 1012 316H842C810 206 712 130 562 130C362 130 248 272 240 479H1030V526C1030 854 844 1080 550 1080C270 1080 72 847 72 526C72 208 252 -24 562 -24ZM242 625C260 811 377 928 550 928C724 928 842 811 860 625Z'], 'i': [422, 'M126 0H296V1056H126ZM211 1262C275 1262 327 1314 327 1378C327 1442 275 1494 211 1494C147 1494 95 1442 95 1378C95 1314 147 1262 211 1262Z'], 'k': [1039, 'M126 0H296V390L414 497L827 0H1043L544 604L1009 1056H789L298 581H296V1490H126Z'], 'l': [422, 'M296 1490H126V0H296Z'], 'm': [1718, 'M126 0H296V644C296 826 418 920 551 920C679 920 774 836 774 710V0H944V672C944 815 1038 920 1193 920C1314 920 1422 856 1422 692V0H1592V692C1592 952 1434 1076 1241 1076C1084 1076 966 994 908 886C864 992 750 1076 605 1076C476 1076 359 1009 292 885V1056H126Z'], 'o': [1124, 'M562 -24C855 -24 1052 204 1052 526C1052 850 855 1080 562 1080C269 1080 72 850 72 526C72 204 269 -24 562 -24ZM562 130C362 130 244 286 244 526C244 768 363 926 562 926C761 926 880 767 880 526C880 287 762 130 562 130Z'], 'r': [660, 'M126 0H296V650C296 829 397 908 514 908C563 908 604 900 618 896V1066C604 1068 577 1072 546 1072C414 1072 331 999 292 890H288V1056H126Z'], 's': [972, 'M494 -24C724 -24 898 92 898 288C898 440 806 533 604 581L434 621C332 645 270 692 270 772C270 862 353 934 483 934C619 934 706 852 708 740H874C868 950 703 1080 483 1080C257 1080 100 952 100 772C100 618 202 518 398 472L568 432C662 410 727 364 727 284C727 190 636 122 490 122C342 122 256 190 244 316H76C90 86 268 -24 494 -24Z'], 't': [637, 'M587 1056H373V1344H203V1056H15V910H203V238C203 79 292 0 473 0H587V146H489C402 146 373 174 373 256V910H587Z']}}, 'Medium': {'upm': 2048, 'g': {'D': [1420, 'M618 0C1073 0 1339 284 1339 747C1339 1208 1072 1490 633 1490H136V0ZM358 193V1297H619C951 1297 1116 1092 1116 747C1116 400 951 193 604 193Z'], 'E': [1206, 'M136 0H1138V195H358V663H1080V856H358V1295H1138V1490H136Z'], 'I': [494, 'M358 1490H136V0H358Z'], 'L': [1111, 'M136 0H1063V195H358V1490H136Z'], 'S': [1284, 'M652 -24C990 -24 1209 152 1209 420C1209 633 1071 762 772 833L611 871C406 920 326 982 326 1090C326 1225 453 1320 633 1320C821 1320 943 1215 954 1044H1169C1160 1335 957 1514 636 1514C316 1514 105 1341 105 1079C105 873 237 748 538 677L701 638C908 589 987 523 987 408C987 263 854 170 652 170C429 170 298 286 297 483H75C75 168 295 -24 652 -24Z']}}}

# ---- assets ----
def text(s,font,size,x,y,fill,track=-0.02):
    f=GLYPHS[font.split('-')[1].split('.')[0]]; sc=size/f['upm']
    out=[];px=x
    for ch in s:
        w,d=f['g'][ch]
        out.append(f'<path transform="translate({px:.1f},{y}) scale({sc:.5f},{-sc:.5f})" d="{d}"/>')
        px+=w*sc+track*size
    return f'<g fill="{fill}">{"".join(out)}</g>', px-x-track*size
def taper(d,W=21,R=190):
    p=[tuple(map(float,q)) for q in re.findall(r'([\d.]+),([\d.]+)',d)]
    S=[0]
    for i in range(1,len(p)): S.append(S[-1]+((p[i][0]-p[i-1][0])**2+(p[i][1]-p[i-1][1])**2)**.5)
    A,B=[],[]
    for i,(x,y) in enumerate(p):
        a,b=p[max(i-1,0)],p[min(i+1,len(p)-1)]; dx,dy=b[0]-a[0],b[1]-a[1]; n=(dx*dx+dy*dy)**.5 or 1
        w=W*min(1,S[i]/R,(S[-1]-S[i])/R); A.append((x-dy/n*w,y+dx/n*w)); B.append((x+dy/n*w,y-dx/n*w))
    return 'M'+' L'.join(f'{x:.2f},{y:.2f}' for x,y in A+B[::-1])+'Z'
def mono(color):
    inner,front,lip,_,_=paths(880)
    return (f'<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024"><rect width="1024" height="1024" fill="#fff"/><path d="{taper(lip)}" fill="#000"/></mask>'
            f'<g mask="url(#m)" fill="{color}"><path d="{inner}"/><path d="{front}"/></g>')
DARK,LIGHT,INK='#06141c','#ffffff','#0b1f2a'
os.makedirs(OUT,exist_ok=True)
def save(path,body,w,h,bg=None):
    p=OUT+'/'+path; os.makedirs(os.path.dirname(p),exist_ok=True)
    r=f'<rect width="{w}" height="{h}" fill="{bg}"/>' if bg else ''
    open(p,'w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">{r}{body}</svg>')
    return p
def png(svgp,out,w,h=None):
    os.makedirs(os.path.dirname(OUT+'/'+out),exist_ok=True)
    subprocess.run(['rsvg-convert','-w',str(w),'-h',str(h or w),svgp,'-o',OUT+'/'+out],check=True)
def place(body,x,y,s): return f'<g transform="translate({x},{y}) scale({s})">{body}</g>'
for t,bg,ink,sub in (('dark',DARK,'#ffffff','#7fd8cf'),('light',LIGHT,INK,'#137f86')):
    p=save(f'logo/mark-{t}.svg',mark(t),1024,1024); png(p,f'logo/mark-{t}.png',2048)
    # horizontal
    a,wa=text('Kernova','InterDisplay-Bold.otf',230,0,0,ink)
    b,wb=text('Slides','InterDisplay-Regular.otf',230,0,0,sub)
    W=int(520+wa+60+wb+80)
    body=place(mark(t),20,-20,.49)+place(a,530,322,1)+place(b,530+wa+60,322,1)
    for n,c in ((f'lockup-horizontal-{t}',None),(f'lockup-horizontal-{t}-bg',bg)):
        p=save(f'logo/{n}.svg',body,W,480,c); png(p,f'logo/{n}.png',W*2,960)
    a,wa=text('Kernova','InterDisplay-Bold.otf',200,0,0,ink)
    b,wb=text('SLIDES','InterDisplay-Medium.otf',76,0,0,sub,.34)
    body=place(mark(t),88,-40,.8)+place(a,500-wa/2,900,1)+place(b,500-wb/2,1030,1)
    p=save(f'logo/lockup-stacked-{t}.svg',body,1000,1080); png(p,f'logo/lockup-stacked-{t}.png',2000,2160)
    # social card
    a,wa=text('Kernova Slides','InterDisplay-Bold.otf',92,0,0,ink)
    b,wb=text('From core idea to clear deck.','InterDisplay-Regular.otf',40,0,0,sub,0)
    body=place(mark(t),340,-20,.51)+place(a,600-wa/2,500,1)+place(b,600-wb/2,575,1)
    p=save(f'social/social-{t}.svg',body,1200,630,bg); png(p,f'social/social-{t}-1200x630.png',1200,630)
    body=place(mark(t),710,-10+240,.98)+place(*[text('Kernova','InterDisplay-Bold.otf',130,0,0,ink)[0]],1200-text('Kernova','InterDisplay-Bold.otf',130,0,0,ink)[1]/2,1310,1)
    p=save(f'splash/splash-{t}.svg',body,2400,1800,bg); png(p,f'splash/splash-{t}-2400x1800.png',2400,1800)
for n,c in (('black','#000000'),('white','#ffffff')):
    p=save(f'logo/mark-mono-{n}.svg',mono(c),1024,1024); png(p,f'logo/mark-mono-{n}.png',2048)
# app icons
full=save('icons/app-icon.svg',mark('dark'),1024,1024,DARK)
png(full,'icons/ios-app-store-1024.png',1024); png(full,'icons/apple-touch-icon-180.png',180)
Image.open(OUT+'/icons/ios-app-store-1024.png').convert('RGB').save(OUT+'/icons/ios-app-store-1024.png')
tile=save('icons/icon-rounded.svg',f'<rect x="20" y="20" width="984" height="984" rx="220" fill="{DARK}"/>'+mark('dark'),1024,1024)
for s in (192,512): png(tile,f'icons/pwa-{s}.png',s)
safe=save('icons/android-foreground.svg',place(mark('dark'),154,154,.7),1024,1024)
png(safe,'icons/android-foreground-432.png',432)
bgp=save('icons/android-background.svg','',1024,1024,DARK); png(bgp,'icons/android-background-432.png',432)
mk=save('icons/maskable.svg',place(mark('dark'),102,102,.8),1024,1024,DARK); png(mk,'icons/pwa-maskable-512.png',512)
png(safe,'icons/play-tmp.png',512); png(full,'icons/play-store-512.png',512); os.remove(OUT+'/icons/play-tmp.png')
fav=save('favicon/favicon.svg',f'<rect width="1024" height="1024" rx="220" fill="{DARK}"/>'+place(small('dark'),41,41,.92).replace('#000000',DARK),1024,1024)
for s in (16,32,48): png(fav,f'favicon/favicon-{s}.png',s)
ims=[Image.open(f'{OUT}/favicon/favicon-{s}.png').convert('RGBA') for s in (48,32,16)]
ims[0].save(OUT+'/favicon/favicon.ico',sizes=[(48,48),(32,32),(16,16)],append_images=ims[1:])
open(OUT+'/README.txt','w').write("""KERNOVA SLIDES - brand kit
Tagline: From core idea to clear deck.

logo/     mark (dark, light, mono) and lockups. Files ending -bg have a background.
icons/    iOS, Play Store, Android adaptive, PWA and maskable
favicon/  .svg, .ico and PNGs
social/   1200x630 share images
splash/   splash screens

Colours: Night #06141C | Ink #0B1F2A | Mint #62E29A | Teal #2DB2BD | Blue #2C78BC | Cyan #35C8F5
Typeface: Inter Display (SIL Open Font License). Logo text is already outlined.
Use "-dark" files on dark backgrounds, "-light" on light ones.
Below 48 px use the favicon art, not the detailed mark.
""")
# preview sheet
S=Image.new('RGB',(1600,2050),'#8a949a')
def put(f,x,y,w,bg=None):
    im=Image.open(OUT+'/'+f).convert('RGBA'); im=im.resize((w,int(im.height*w/im.width)),Image.LANCZOS)
    if bg:
        c=Image.new('RGBA',im.size,bg); c.alpha_composite(im); im=c
    S.paste(im,(x,y),im)
put('logo/lockup-horizontal-dark-bg.png',0,0,800); put('logo/lockup-horizontal-light-bg.png',800,0,800)
put('logo/lockup-stacked-dark.png',20,330,480,DARK); put('logo/lockup-stacked-light.png',520,330,480,LIGHT)
put('icons/pwa-512.png',1040,340,400)
put('logo/mark-mono-black.png',20,900,330,LIGHT); put('logo/mark-mono-white.png',370,900,330,'#000')
put('icons/pwa-maskable-512.png',720,900,330)
x=1100
for s in (48,32,16):
    im=Image.open(f'{OUT}/favicon/favicon-{s}.png').convert('RGBA'); S.paste(im,(x,1040),im); x+=80
put('social/social-dark-1200x630.png',20,1260,780); put('social/social-light-1200x630.png',810,1260,780)
put('splash/splash-dark-2400x1800.png',20,1690,460)
S.save(OUT+'/preview.png')

print('Brand kit written to', os.path.abspath(OUT))
