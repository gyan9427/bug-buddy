// Original SVG characters. Colours come from CSS classes so the CSP needs no inline styles.

export const MASCOT_SVG = `
<svg viewBox="0 0 120 108" aria-hidden="true">
  <ellipse class="shadow" cx="60" cy="102" rx="32" ry="5"/>
  <g class="body">
    <g class="wing wing-l"><ellipse cx="30" cy="56" rx="19" ry="12" transform="rotate(-28 30 56)"/></g>
    <g class="wing wing-r"><ellipse cx="90" cy="56" rx="19" ry="12" transform="rotate(28 90 56)"/></g>
    <g class="antenna antenna-l"><path d="M47 30 Q40 12 29 11"/><circle cx="28" cy="11" r="5"/></g>
    <g class="antenna antenna-r"><path d="M73 30 Q80 12 91 11"/><circle cx="92" cy="11" r="5"/></g>
    <g class="feet"><ellipse cx="44" cy="96" rx="9" ry="5"/><ellipse cx="76" cy="96" rx="9" ry="5"/></g>
    <ellipse class="shell" cx="60" cy="68" rx="33" ry="30"/>
    <ellipse class="belly" cx="60" cy="80" rx="20" ry="16"/>
    <circle class="head" cx="60" cy="48" r="27"/>
    <g class="eyes-open">
      <circle class="eye" cx="49" cy="46" r="10"/><circle class="eye" cx="71" cy="46" r="10"/>
      <circle class="pupil" cx="50" cy="47" r="5.6"/><circle class="pupil" cx="70" cy="47" r="5.6"/>
      <circle class="glint" cx="52" cy="44.5" r="2"/><circle class="glint" cx="72" cy="44.5" r="2"/>
    </g>
    <g class="eyes-closed"><path d="M41 47 q8 7 16 0"/><path d="M63 47 q8 7 16 0"/></g>
    <circle class="blush" cx="39" cy="59" r="4.5"/><circle class="blush" cx="81" cy="59" r="4.5"/>
    <path class="mouth smile" d="M52 61 q8 8 16 0"/>
    <ellipse class="mouth gasp" cx="60" cy="64" rx="4.5" ry="5.5"/>
  </g>
  <text class="alert" x="100" y="40">!</text>
  <g class="zzz"><text x="90" y="34">z</text><text x="100" y="22">z</text><text x="108" y="12">z</text></g>
</svg>`;

export const INSECT_SVG = `
<svg viewBox="0 0 32 32" aria-hidden="true">
  <g class="legs"><path d="M9 15 3 12M9 20H2M10 24l-5 5M23 15l6-3M23 20h7M22 24l5 5M13 8 9 2M19 8l4-6"/></g>
  <g class="wing wing-l"><ellipse cx="7" cy="13" rx="8" ry="5" transform="rotate(-30 7 13)"/></g>
  <g class="wing wing-r"><ellipse cx="25" cy="13" rx="8" ry="5" transform="rotate(30 25 13)"/></g>
  <ellipse class="shell" cx="16" cy="19" rx="9" ry="10"/>
  <path class="seam" d="M16 11v18"/>
  <circle class="dot" cx="11.5" cy="18" r="1.8"/><circle class="dot" cx="20.5" cy="18" r="1.8"/><circle class="dot" cx="12.5" cy="24" r="1.4"/><circle class="dot" cx="19.5" cy="24" r="1.4"/>
  <circle class="face" cx="16" cy="10" r="6"/>
  <circle class="eye" cx="13.6" cy="9" r="2.1"/><circle class="eye" cx="18.4" cy="9" r="2.1"/>
  <circle class="pupil" cx="13.8" cy="9.3" r="1"/><circle class="pupil" cx="18.2" cy="9.3" r="1"/>
</svg>`;
