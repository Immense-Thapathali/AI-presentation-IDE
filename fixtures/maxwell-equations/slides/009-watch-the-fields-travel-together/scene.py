from manim import *
import numpy as np

class EMWaveScene(ThreeDScene):
    def construct(self):
        self.camera.background_color = "#0D1B2A"
        self.set_camera_orientation(phi=68 * DEGREES, theta=-48 * DEGREES)

        axes = ThreeDAxes(
            x_range=[-3, 3, 1], y_range=[-1.7, 1.7, 1], z_range=[-1.7, 1.7, 1],
            x_length=8, y_length=3.2, z_length=3.2,
            axis_config={"color": "#A9C3D2", "stroke_width": 2},
        )
        title = Text("Maxwell's equations make waves", font_size=30, color=WHITE)
        legend = MathTex(r"\mathbf E\parallel\hat y", r"\qquad", r"\mathbf B\parallel\hat z", color=WHITE).scale(0.72)
        rule = MathTex(r"\nabla\times\mathbf E=-\partial_t\mathbf B", color="#70D6D0").scale(0.67)
        title.to_edge(UP, buff=0.25)
        legend.to_edge(LEFT, buff=0.45).shift(UP * 0.45)
        rule.to_edge(DOWN, buff=0.35)
        self.add_fixed_in_frame_mobjects(title, legend, rule)
        self.add(axes)

        phase = ValueTracker(0)
        k = 1.35
        omega = 1.35
        electric = always_redraw(lambda: ParametricFunction(
            lambda x: axes.c2p(x, 1.15 * np.sin(k * x - phase.get_value()), 0),
            t_range=(-3.0, 3.0), color="#42D6C3", stroke_width=6,
        ))
        magnetic = always_redraw(lambda: ParametricFunction(
            lambda x: axes.c2p(x, 0, 1.15 * np.sin(k * x - phase.get_value())),
            t_range=(-3.0, 3.0), color="#FFB86B", stroke_width=6,
        ))
        e_label = MathTex(r"E_y", color="#42D6C3").scale(0.75).move_to(axes.c2p(-2.8, 1.35, 0))
        b_label = MathTex(r"B_z", color="#FFB86B").scale(0.75).move_to(axes.c2p(-2.8, 0, 1.35))
        x_label = MathTex(r"+x\ \text{(propagation)}", color=WHITE).scale(0.62).move_to(axes.c2p(2.0, -1.25, -1.0))
        self.add(electric, magnetic, e_label, b_label, x_label)
        self.play(phase.animate.set_value(2 * PI), run_time=5, rate_func=linear)
        self.wait(0.8)
