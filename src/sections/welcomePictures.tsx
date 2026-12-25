import type { ReactNode } from "react";

/** The pictures of the welcome window. Their colours come from the design, like everything else. */
function Scene({ children }: { children: ReactNode }) {
  return <svg className="scene" viewBox="0 0 640 260" aria-hidden="true" preserveAspectRatio="xMidYMid slice">{children}</svg>;
}

const COVERS = [
  <>
    <rect className="fill-bar-2" width="160" height="92" />
    <circle className="fill-accent" cx="118" cy="30" r="13" />
    <path className="fill-ink" d="M0 92V70l38-34 30 28 22-18 70 46z" />
  </>,
  <>
    <rect className="fill-accent" width="160" height="92" />
    {[0, 1, 2, 3].flatMap((row) => [0, 1, 2, 3, 4, 5, 6].filter((x) => (x + row) % 2 === 0).map((x) => (
      <rect className="fill-ink" key={`${row} ${x}`} x={x * 23} y={row * 23} width="23" height="23" />
    )))}
    <circle className="fill-panel" cx="80.500" cy="57.500" r="8" />
  </>,
  <>
    <rect className="fill-ink" width="160" height="92" />
    <path className="line-panel" d="M0 60c20 0 20-34 40-34s20 44 40 44 20-52 40-52 20 26 40 26" />
    <path className="line-accent" d="M0 76c26 0 26-18 52-18s26 14 52 14 28-26 56-26" />
  </>,
];

/** Cards of projects, the one in the middle in front. */
export function ProjectsPicture() {
  const card = (cover: number, x: number, y: number, open: boolean) => (
    <g transform={`translate(${x} ${y})`} key={cover}>
      <rect className="card-shape" width="176" height="176" rx="6" />
      <svg x="8" y="8" width="160" height="92">{COVERS[cover]}</svg>
      <rect className="fill-ink" x="10" y="114" width={[78, 96, 64][cover]} height="9" rx="2" />
      <rect className="fill-line" x="10" y="132" width="156" height="4" rx="2" />
      <rect className="fill-ink" x="10" y="132" width={[60, 112, 34][cover]} height="4" rx="2" />
      <circle className={open ? "fill-accent" : "fill-ok"} cx="14" cy="155" r="4" />
      <rect className="fill-muted" x="25" y="152" width="62" height="6" rx="2" />
      <rect className="fill-line" x="122" y="152" width="44" height="6" rx="2" />
    </g>
  );
  return <Scene>{card(0, 58, 56, false)}{card(2, 406, 56, false)}{card(1, 232, 34, true)}</Scene>;
}

/** Model files on the left, one of them in memory on the right. */
export function ModelsPicture() {
  const cube = (x: number, y: number, r: number, className: string) => (
    <g className={className} transform={`translate(${x} ${y})`}>
      <path d={`M0 ${-r}l${r * 0.87} ${r / 2}v${r}L0 ${r}l${-r * 0.87} ${-r / 2}v${-r}z`} />
      <path d={`M${-r * 0.87} ${-r / 2}L0 0l${r * 0.87} ${-r / 2}M0 0v${r}`} />
    </g>
  );
  const pins = [0, 1, 2, 3, 4, 5].map((i) => 74 + i * 22);
  return (
    <Scene>
      {[230, 150, 86].map((width, i) => (
        <g key={width} transform={`translate(56 ${46 + i * 60})`}>
          <rect className="card-shape" width="300" height="48" rx="6" />
          {cube(26, 24, 11, i === 1 ? "cube on" : "cube")}
          <rect className="fill-ink" x="50" y="13" width={[104, 88, 120][i]} height="8" rx="2" />
          <rect className="fill-line" x="50" y="31" width="234" height="5" rx="2" />
          <rect className={i === 1 ? "fill-accent" : "fill-bar-2"} x="50" y="31" width={width} height="5" rx="2" />
        </g>
      ))}
      <path className="line-accent dashed" d="M356 130h72" />
      {pins.map((y) => <path className="pin" key={y} d={`M428 ${y}h-10M584 ${y}h10M${y + 377} 52v-10M${y + 377} 208v10`} />)}
      <rect className="card-shape" x="428" y="52" width="156" height="156" rx="8" />
      <rect className="fill-well" x="446" y="70" width="120" height="120" rx="5" />
      {cube(506, 130, 38, "cube on")}
    </Scene>
  );
}

/** Three services: one runs, one only answers and one has failed. */
export function ServicesPicture() {
  const lamps = [
    <circle className="fill-ok" key="on" cx="24" cy="142" r="6" />,
    <path className="cross" key="failed" d="M19 137l10 10M29 137l-10 10" />,
    <circle className="ring" key="ring" cx="24" cy="142" r="5" />,
  ];
  return (
    <Scene>
      {["3000", "8080", "5432"].map((port, i) => (
        <g key={port} transform={`translate(${46 + i * 188} 46)`}>
          <rect className="card-shape" width="172" height="168" rx="6" />
          {Array.from({ length: 9 }, (_, bar) => (
            <rect className={i === 0 ? "fill-accent" : "fill-line"} key={bar} x={18 + bar * 13} y="20" width="6" height="28" />
          ))}
          <text className="port-text" x="17" y="86">{port}</text>
          <rect className="fill-ink" x="18" y="104" width={[92, 74, 104][i]} height="8" rx="2" />
          {lamps[i]}
          <rect className="fill-muted" x="40" y="139" width={[48, 38, 56][i]} height="6" rx="2" />
          {i === 0 && <rect className="fill-ink" x="138" y="135" width="14" height="14" rx="2" />}
        </g>
      ))}
    </Scene>
  );
}

/** What an AI writes becomes entries. */
export function GuidePicture() {
  return (
    <Scene>
      <path className="card-shape" d="M66 34h138l30 30v162H66z" />
      <path className="card-shape" d="M204 34v30h30" />
      <text className="brace" x="84" y="80">{"{"}</text>
      {[[106, 92], [106, 66], [122, 74], [122, 48], [106, 82]].map(([x, width], i) => (
        <g key={i}>
          <rect className="fill-accent" x={x} y={96 + i * 18} width="22" height="7" rx="2" />
          <rect className="fill-muted" x={x! + 28} y={96 + i * 18} width={width! - 20} height="7" rx="2" />
        </g>
      ))}
      <text className="brace" x="84" y="210">{"}"}</text>
      <path className="line-accent" d="M258 130h56M300 116l14 14-14 14" />
      <path className="fill-accent" d="M286 66l5 13 13 5-13 5-5 13-5-13-13-5 13-5z" />
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(340 ${38 + i * 64})`}>
          <rect className="card-shape" width="244" height="54" rx="6" />
          <rect className={["fill-accent", "fill-bar-2", "fill-ink"][i]} x="10" y="10" width="52" height="34" rx="3" />
          <rect className="fill-ink" x="76" y="16" width={[84, 104, 66][i]} height="8" rx="2" />
          <rect className="fill-muted" x="76" y="32" width={[112, 72, 96][i]} height="6" rx="2" />
          <path className="tick" d="M212 27l6 6 11-12" />
        </g>
      ))}
    </Scene>
  );
}
