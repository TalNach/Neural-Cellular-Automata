import './style.css';

// Stage 0: just a full-window black canvas.

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d');

function resize(): void {
  // The canvas has two sizes: its CSS size (set in style.css) and its backing
  // store (the real pixels). Multiplying by devicePixelRatio keeps it sharp
  // on high-DPI screens.
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  if (ctx) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
}

window.addEventListener('resize', resize);
resize();
