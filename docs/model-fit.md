# How well does pitch control predict passes?

Data: 1517 passes in 2 matches with a clear outcome, 218 of them intercepted (14.4%).
Each model gives the passing team's control of the spot the ball was sent to, at the moment of the pass.
Control goes through a two-parameter logistic regression to predict whether the pass was completed.
Constants are fitted on all but one match and scored on the one left out, for each in turn.

| model | log-loss (lower is better) | gain over base rate | 95% interval of the gain |
|---|---|---|---|
| base rate | 0.4225 | 0 | |
| nearest player | 0.4211 | +0.0014 | -0.0013 to +0.0045 |
| instant | 0.4220 | +0.0005 | -0.0057 to +0.0067 |
| ball | 0.4201 | +0.0024 | -0.0044 to +0.0087 |

Best settings found on all passes: instant {"react": 0.7, "vmax": 4.0, "sigma": 0.2}; ball-aware {"react": 1.0, "vmax": 9.0, "sigma": 0.5, "lam": 8.0, "vball": 10.0}.
Several of them sit on the edge of the search grid (for example a top speed of 9 m/s), which is a sign that the data
can't pin them down. The viewer keeps the physical defaults {"react": 0.7, "vmax": 5.0, "sigma": 0.7, "lam": 4.3, "vball": 15.0}.
Verdict: **no model beats the base rate with confidence, keep the defaults**.

Read it with care. There are only 218 intercepted passes, and every interval above includes zero or only just clears it.
A pass that fails is often a bad decision or a bad touch, which a model of space can't see.
