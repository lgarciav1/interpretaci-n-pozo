/**
 * «¿Qué tendría que pasar?» en el dock (docs/decisiones/0104): se descubre solo (`src/modules/<id>/dock.tsx`) y aparece
 * en la biblioteca de herramientas. El panel está en `WhatItTakesPanel.tsx`.
 */
import type { DockPanelDef } from '../../ui/dockPanel';
import { WHAT_IT_TAKES_PANEL_ID, WhatItTakesPanel } from './WhatItTakesPanel';

export const dockPanels: DockPanelDef[] = [
  {
    id: WHAT_IT_TAKES_PANEL_ID,
    title: '¿Qué tendría que pasar?',
    icon: 'sigma',
    description: 'Cuánto habría que equivocarse en los parámetros para cambiar cada conclusión de una zona, y qué haría falta para llegar a un objetivo.',
    keywords: ['robustez', 'margen', 'abogado del diablo', 'qué tendría que pasar', 'que tendria que pasar', 'sensibilidad inversa', 'objetivo', 'fragilidad', 'sigma'],
    component: WhatItTakesPanel,
  },
];
