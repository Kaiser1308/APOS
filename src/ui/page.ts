import { STYLES } from './page-styles.js';
import { ELEMENTS } from './page-elements.js';
import { HOME } from './page-home.js';
import { DETAIL } from './page-detail.js';
import { CLIENT } from './page-client.js';
import { READABLE } from './page-readable.js';
import { EVIDENCE } from './page-evidence.js';

/** Built entirely into tsc output; all controller/agent text is placed using textContent. */
export const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>APOS</title>
<style>${STYLES}</style>
</head>
<body>
<a class="skip" href="#view">Skip to content</a>
<header>
  <div class="brand"><span class="mark" aria-hidden="true">Λ</span>APOS</div>
  <span class="scope muted">Controller / read-only</span>
  <button type="button" id="menu" aria-expanded="false" aria-controls="nav">Menu</button>
  <div class="meta"><div id="read"></div><div id="last"></div></div>
</header>
<div id="shell">
<nav id="nav" aria-label="Project navigation">
  <a href="#attention" data-page="attention">Needs you</a>
  <a href="#goals" data-page="goals">Goals</a>
  <a href="#plan" data-page="plan">Kế hoạch</a>
  <small>Human / Lead / Done<br>Controller records only</small>
</nav>
<main id="main"><div id="feedback"></div><div id="view" tabindex="-1"></div></main>
</div>
<script>(function () {${ELEMENTS}${READABLE}${EVIDENCE}${HOME}${DETAIL}${CLIENT}})();</script>
</body>
</html>`;
