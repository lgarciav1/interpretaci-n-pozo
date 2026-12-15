/**
 * Presentación en la paleta de comandos (se descubre sola, docs/decisiones/0018). Va en el grupo «Vistas» para que
 * siga disponible durante el modo defensa.
 */
import type { CommandSource } from '../../ui';
import { openPresentation, usePresentation } from './store';

export const commands: CommandSource = () =>
  usePresentation.getState().open
    ? []
    : [
        {
          id: 'presentation:open',
          title: 'Abrir la presentación de la defensa',
          group: 'Vistas',
          keywords: ['presentacion', 'diapositivas', 'slides', 'deck', 'defensa', 'exposicion', 'proyectar'],
          icon: 'present',
          run: () => openPresentation(),
        },
        {
          id: 'presentation:open-start',
          title: 'Presentación desde la portada',
          group: 'Vistas',
          keywords: ['presentacion', 'diapositivas', 'slides', 'inicio', 'principio'],
          icon: 'present',
          run: () => openPresentation(0),
        },
      ];
