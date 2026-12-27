#import "/template/deck.typ": *

== The Induction Loop

#grid(
  columns: (1fr, 1fr),
  gutter: 1em,
  align: horizon,
  [
    Faraday's law:
    $ cal(E) = - (dif Phi_B) / (dif t) $
    Lenz's law fixes the sign: the induced current opposes the change in flux.
  ],
  diagram(
    node-stroke: 1pt,
    spacing: 2.6em,
    node((0, 0), [moving magnet], corner-radius: 4pt),
    edge("-|>", [$dif Phi_B \/ dif t$]),
    node((1, 0), [EMF $cal(E)$], corner-radius: 4pt),
    edge("-|>"),
    node((1, 1), [current $I$], corner-radius: 4pt),
    edge((1, 1), (0, 0), "-|>", [opposing $bold(B)$], bend: 30deg),
  ),
)
