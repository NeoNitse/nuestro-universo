import './styles/main.css';
import { Experience } from './core/Experience';

const canvas = document.querySelector<HTMLCanvasElement>('#galaxy-canvas');

if (!canvas) {
  throw new Error('Canvas element #galaxy-canvas not found.');
}

const experience = new Experience(canvas);

window.addEventListener(
  'pagehide',
  () => {
    experience.dispose();
  },
  { once: true }
);

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    experience.dispose();
  });
}
