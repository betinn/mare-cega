// As cores da cena saem dos mesmos valores do design system (tokens.css).

import { Color, Vector3 } from 'three';

export const PALETA = {
  zenite: new Color('#01040a'),
  horizonte: new Color('#0a2733'),
  aguaFunda: new Color('#020c13'),
  aguaRasa: new Color('#0a3340'),
  lua: new Color('#f4ecd9'),
  plancton: new Color('#37f0cb'),
  brasa: new Color('#ff5c2e'),
  lanterna: new Color('#ffc44d'),
  medusa: new Color('#a682ff'),
  osso: new Color('#f4ecd9'),
  luaDir: new Vector3(-0.42, 0.36, -0.83).normalize(),
  nevoa: 0.0105,
};
