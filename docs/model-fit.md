# How well does pitch control predict passes?

Data: 818 passes in Sample Game 2 with a clear outcome, 95 of them intercepted (11.6%).
Each model gives the passing team's control of the spot the ball was sent to, at the moment of the pass.
Control goes through a two-parameter logistic regression to predict whether the pass was completed.
Constants are fitted on one half of the match and scored on the other half, then the halves are swapped.

| model | log-loss (lower is better) | gain over base rate | 95% interval of the gain |
|---|---|---|---|
| base rate | 0.3592 | 0 | |
| nearest player | 0.3594 | -0.0003 | -0.0040 to +0.0038 |
| instant | 0.3561 | +0.0031 | -0.0056 to +0.0122 |
| ball | 0.3534 | +0.0058 | -0.0011 to +0.0126 |

Best settings found on all passes: instant {"react": 0.3, "vmax": 4.0, "sigma": 0.2}; ball-aware {"react": 1.0, "vmax": 9.0, "sigma": 0.2, "lam": 8.0, "vball": 10.0}.
Several of them sit on the edge of the search grid (for example a top speed of 9 m/s), which is a sign that the data
can't pin them down. The viewer keeps the physical defaults {"react": 0.7, "vmax": 5.0, "sigma": 0.7, "lam": 4.3, "vball": 15.0}.
Verdict: **no model beats the base rate with confidence, keep the defaults**.

Read it with care. There are only 95 intercepted passes, and every interval above includes zero or only just clears it.
A pass that fails is often a bad decision or a bad touch, which a model of space can't see.
