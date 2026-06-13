/* global React, ReactDOM */
const { useState } = React;

/* ── palette from the source screenshot ───────────────── */
const PALETTE = ["#3a2415", "#5b3a23", "#e8c08c", "#a06a45", "#9a6526"];

/* ── harmony diagrams: simple wheel geometry (dots + links) ── */
const C = 13, R = 6.6;
const pt = (deg) => [
  +(C + R * Math.sin((deg * Math.PI) / 180)).toFixed(2),
  +(C - R * Math.cos((deg * Math.PI) / 180)).toFixed(2),
];
function Dots({ pts }) {
  return pts.map(([x, y], i) => <circle key={i} className="dot" cx={x} cy={y} r="2" />);
}
const HARMONIES = [
  {
    id: "mono", title: "Монохром",
    svg: (
      <g>
        <line className="stroke" x1={C} y1={C - R} x2={C} y2={C + R} />
        <Dots pts={[pt(0), [C, C], pt(180)]} />
      </g>
    ),
  },
  {
    id: "complementary", title: "Комплементарная",
    svg: (
      <g>
        <line className="stroke" x1={pt(0)[0]} y1={pt(0)[1]} x2={pt(180)[0]} y2={pt(180)[1]} />
        <Dots pts={[pt(0), pt(180)]} />
      </g>
    ),
  },
  {
    id: "analogous", title: "Аналоговая",
    svg: (
      <g>
        <path className="stroke" d={`M ${pt(-30).join(" ")} A ${R} ${R} 0 0 1 ${pt(30).join(" ")}`} />
        <Dots pts={[pt(-30), pt(0), pt(30)]} />
      </g>
    ),
  },
  {
    id: "triadic", title: "Триада",
    svg: (
      <g>
        <polygon className="stroke" points={[pt(0), pt(120), pt(240)].map((p) => p.join(",")).join(" ")} />
        <Dots pts={[pt(0), pt(120), pt(240)]} />
      </g>
    ),
  },
  {
    id: "split", title: "Раздельно-комплементарная",
    svg: (
      <g>
        <line className="stroke" x1={pt(0)[0]} y1={pt(0)[1]} x2={pt(150)[0]} y2={pt(150)[1]} />
        <line className="stroke" x1={pt(0)[0]} y1={pt(0)[1]} x2={pt(210)[0]} y2={pt(210)[1]} />
        <Dots pts={[pt(0), pt(150), pt(210)]} />
      </g>
    ),
  },
  {
    id: "tetradic", title: "Тетрада",
    svg: (
      <g>
        <polygon className="stroke" points={[pt(0), pt(90), pt(180), pt(270)].map((p) => p.join(",")).join(" ")} />
        <Dots pts={[pt(0), pt(90), pt(180), pt(270)]} />
      </g>
    ),
  },
];

function Plugin() {
  const [active, setActive] = useState("mono");
  return (
    <div className="plugin">
      <header className="hdr">
        <img className="hdr__icon" src="assets/icon.png" alt="" />
        <h1 className="hdr__title">Gradient Map</h1>
        <button className="hdr__close" aria-label="Закрыть">
          <svg viewBox="0 0 24 24" fill="none">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div className="body">
        <section className="section">
          <p className="label">Палитра</p>
          <div className="palette">
            {PALETTE.map((c, i) => (
              <div key={i} className="swatch" style={{ background: c }} title={c} />
            ))}
          </div>
        </section>

        <section className="section">
          <p className="label">Гармония</p>
          <div className="harmony">
            {HARMONIES.map((h) => (
              <button
                key={h.id}
                className="chip"
                aria-pressed={active === h.id}
                title={h.title}
                onClick={() => setActive(h.id)}
              >
                <svg viewBox="0 0 26 26">{h.svg}</svg>
              </button>
            ))}
          </div>
        </section>

        <button className="btn">Перекрасить</button>

        <p className="foot">Палитра готова. Выберите гармонию и нажмите «Перекрасить».</p>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<Plugin />);
