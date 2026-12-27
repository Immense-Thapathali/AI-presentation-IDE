from manim import *
import numpy as np
from pathlib import Path
import math
import struct
import wave

# Render with:  manim -pqh faraday_law.py CoilDemonstration

BASE_DIR = Path(__file__).resolve().parent
CLICK_SOUND = BASE_DIR / "click.wav"

# ---------------- STYLE ----------------
BG = "#0E1116"
FLUX_COLOR = YELLOW
EMF_COLOR = GREEN_B
COIL_COLOR = "#C9894B"
FIELD_COLOR = BLUE_C

# ---------------- GEOMETRY ----------------
COIL_Y = 1.2
COIL_R = 1.1
TURNS_X = np.linspace(-0.36, 0.36, 7)
T_END = 15.2

# (start time, end time, start x, end x) of the magnet
MOTION = [
    (0.0, 1.0, -5.0, -5.0),
    (1.0, 4.5, -5.0, 0.0),   # slow approach
    (4.5, 6.5, 0.0, 0.0),    # rest inside the coil
    (6.5, 10.0, 0.0, 5.0),   # slow exit
    (10.0, 11.0, 5.0, 5.0),
    (11.0, 14.2, 5.0, -5.0),  # fast pass back
    (14.2, T_END, -5.0, -5.0),
]


def magnet_x(t):
    for t0, t1, x0, x1 in MOTION:
        if t <= t1:
            u = np.clip((t - t0) / (t1 - t0), 0, 1)
            return x0 + (x1 - x0) * u * u * (3 - 2 * u)
    return MOTION[-1][3]


def flux(t):
    """Flux of a dipole through the coil (1 = magnet at a turn's centre)."""
    d = magnet_x(t) - TURNS_X
    return float(np.mean((1 + (d / COIL_R) ** 2) ** -1.5))


def emf(t, h=1e-3):
    """Faraday's law: minus the rate of change of flux."""
    return -(flux(t + h) - flux(t - h)) / (2 * h)


def create_click_sound():
    rate = 44100
    frames = bytearray()
    for i in range(int(rate * 0.05)):
        t = i / rate
        value = 0.18 * math.exp(-t / 0.008) * math.sin(2 * math.pi * 1400 * t)
        frames.extend(struct.pack("<h", int(value * 32767)))

    with wave.open(str(CLICK_SOUND), "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(rate)
        audio.writeframes(frames)


def make_magnet():
    south = Rectangle(width=0.7, height=0.5, stroke_width=0,
                      fill_color=BLUE_E, fill_opacity=1)
    north = south.copy().set_fill(RED_E).next_to(south, RIGHT, buff=0)
    outline = SurroundingRectangle(VGroup(south, north), buff=0,
                                   color=WHITE, stroke_width=2)
    labels = VGroup(
        Text("S", font_size=24, weight=BOLD).move_to(south),
        Text("N", font_size=24, weight=BOLD).move_to(north),
    )
    return VGroup(south, north, outline, labels).set_z_index(2)


def make_field():
    """Real dipole field lines: r = L sin^2(theta)."""
    lines = VGroup()
    for L, opacity in [(0.95, 0.8), (1.4, 0.6), (2.1, 0.4)]:
        for side in (1, -1):
            def point(th, L=L, side=side):
                r = L * np.sin(th) ** 2
                return np.array([r * np.cos(th), side * r * np.sin(th), 0])

            line = ParametricFunction(point, t_range=[0.02, PI - 0.02],
                                      color=FIELD_COLOR, stroke_width=2.5)
            # Outside the magnet the field runs from N (right) to S (left)
            tip = Triangle(color=FIELD_COLOR, fill_opacity=1, stroke_width=0)
            tip.scale(0.08).rotate(PI / 2).move_to(point(PI / 2))
            line.set_stroke(opacity=opacity)
            tip.set_fill(opacity=opacity)
            lines.add(VGroup(line, tip))
    return lines.set_z_index(1)


def make_coil_half(front):
    start = -PI / 2 if front else PI / 2
    return VGroup(*[
        ParametricFunction(
            lambda a, x=x: np.array(
                [x + 0.22 * np.cos(a), COIL_Y + COIL_R * np.sin(a), 0]),
            t_range=[start, start + PI],
            color=COIL_COLOR,
            stroke_width=5 if front else 3,
            stroke_opacity=1 if front else 0.45,
        )
        for x in TURNS_X
    ]).set_z_index(3 if front else 0)


class CoilDemonstration(Scene):

    def click(self):
        self.add_sound(str(CLICK_SOUND))

    def construct(self):
        self.camera.background_color = BG
        create_click_sound()

        # ---------------- OPENING QUESTION ----------------
        question = Text("How can a magnet create electricity?", font_size=40)
        self.click()
        self.play(Write(question), run_time=1.8)
        self.wait(1)
        self.play(FadeOut(question, shift=UP * 0.3))

        # ---------------- ACTORS ----------------
        time = ValueTracker(0)

        def position():
            return np.array([magnet_x(time.get_value()), COIL_Y, 0])

        back, front = make_coil_half(False), make_coil_half(True)

        magnet = make_magnet().move_to(position())
        magnet.add_updater(lambda m: m.move_to(position()))

        field_template = make_field()
        field = always_redraw(
            lambda: field_template.copy().shift(position()).set_z_index(1))

        # Induced current, shown on the near side of the coil
        def current_arrows():
            e = emf(time.get_value())
            strength = min(abs(e) / 0.8, 1)
            direction = UP if e < 0 else DOWN
            arrows = VGroup()
            for x in TURNS_X[1::2]:
                centre = np.array([x + 0.22, COIL_Y, 0])
                arrows.add(Arrow(
                    centre - 0.35 * direction, centre + 0.35 * direction,
                    buff=0, color=EMF_COLOR, stroke_width=6,
                    max_tip_length_to_length_ratio=0.35,
                ).set_opacity(strength))
            return arrows.set_z_index(4)

        current = always_redraw(current_arrows)

        # ---------------- GRAPHS ----------------
        def make_axes(y_range, centre):
            return Axes(
                x_range=[0, T_END, T_END], y_range=y_range,
                x_length=5.6, y_length=1.8, tips=False,
                axis_config={"color": GREY_B, "stroke_width": 2,
                             "include_ticks": False},
            ).move_to(centre)

        flux_axes = make_axes([0, 1.1, 1.1], [-3.5, -2.5, 0])
        emf_axes = make_axes([-4, 4, 4], [3.5, -2.5, 0])

        flux_title = MathTex(r"\text{flux } \Phi_B", color=FLUX_COLOR)
        flux_title.scale(0.75).next_to(flux_axes, UP, buff=0.1)
        emf_title = MathTex(r"\text{voltage } \mathcal{E}", color=EMF_COLOR)
        emf_title.scale(0.75).next_to(emf_axes, UP, buff=0.1)

        samples = np.linspace(0, T_END, 900)

        def trace(axes, func, color):
            values = [func(s) for s in samples]

            def draw():
                t = time.get_value()
                pts = [axes.c2p(s, v) for s, v in zip(samples, values) if s < t]
                pts.append(axes.c2p(t, func(t)))
                curve = VMobject(color=color, stroke_width=4)
                curve.set_points_as_corners(pts if len(pts) > 1 else pts * 2)
                return VGroup(curve, Dot(pts[-1], radius=0.06, color=color))

            return always_redraw(draw)

        flux_trace = trace(flux_axes, flux, FLUX_COLOR)
        emf_trace = trace(emf_axes, emf, EMF_COLOR)

        # ---------------- CAPTIONS ----------------
        def make_caption(words, color=WHITE):
            return Text(words, font_size=26, color=color).to_edge(UP, buff=0.25)

        caption = make_caption("A magnet carries a magnetic field with it.")

        self.play(Create(back), Create(front), run_time=1.5)
        self.play(FadeIn(magnet), FadeIn(caption))
        self.play(LaggedStart(*[Create(l) for l in field_template.copy()
                                .shift(position())], lag_ratio=0.15),
                  run_time=2)
        # Swap the drawn lines for the ones that follow the magnet
        self.remove(*[m for m in self.mobjects
                      if m not in (back, front, magnet, caption)])
        self.add(field, current)
        self.play(
            LaggedStart(Create(flux_axes), Create(emf_axes), lag_ratio=0.2),
            FadeIn(flux_title), FadeIn(emf_title),
        )
        self.add(flux_trace, emf_trace)

        def say(words, color=WHITE):
            nonlocal caption
            new = make_caption(words, color)
            self.click()
            self.play(FadeOut(caption, shift=UP * 0.2),
                      FadeIn(new, shift=UP * 0.2), run_time=0.6)
            caption = new

        def advance(t):
            self.play(time.animate.set_value(t),
                      run_time=t - time.get_value(), rate_func=linear)

        # ---------------- THE EXPERIMENT ----------------
        say("Move it closer: the flux through the coil grows.", FLUX_COLOR)
        advance(4.5)
        say("Lots of flux, but it isn't changing. No voltage!")
        self.play(Indicate(emf_title, color=WHITE, scale_factor=1.3))
        advance(6.5)
        say("Pull it away: the voltage flips sign.", EMF_COLOR)
        advance(11.0)
        say("Now do it faster...")
        advance(T_END)
        say("Faster change, bigger voltage.", EMF_COLOR)
        self.wait(1.5)

        # ---------------- THE LAW ----------------
        for mob in self.mobjects:
            mob.clear_updaters()
        self.play(*[FadeOut(mob) for mob in self.mobjects])

        law = MathTex(r"\mathcal{E}", "=", "-", "N",
                      r"\frac{d\Phi_B}{dt}").scale(2)
        law[0].set_color(EMF_COLOR)
        law[4].set_color(FLUX_COLOR)

        self.click()
        self.play(Write(law), run_time=2)
        self.wait(0.5)

        notes = [
            (law[0], DOWN, "induced voltage", EMF_COLOR),
            (law[2], UP, "opposes the change (Lenz)", RED_B),
            (law[3], DOWN, "number of turns", COIL_COLOR),
            (law[4], UP, "how fast the flux changes", FLUX_COLOR),
        ]
        # Fixed spots keep the four labels from colliding
        spots = [[-4, -1.8, 0], [-3, 1.9, 0], [0, -2.4, 0], [3.2, 1.9, 0]]

        for (part, side, words, color), spot in zip(notes, spots):
            label = Text(words, font_size=24, color=color).move_to(spot)
            arrow = Arrow(label.get_edge_center(-side),
                          part.get_edge_center(side),
                          buff=0.15, color=color, stroke_width=3)
            self.click()
            self.play(FadeIn(label), GrowArrow(arrow),
                      Indicate(part, color=color), run_time=1)
            self.wait(0.6)

        self.play(Create(SurroundingRectangle(law, color=BLUE_B, buff=0.25)))
        self.wait(3)