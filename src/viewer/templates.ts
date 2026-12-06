/**
 * Plantillas de fábrica de pistas por espacio de trabajo. Puro.
 * Las del usuario (fase 7) se guardan en `Project.display.layouts[espacio]` y reemplazan a estas.
 *
 * Convenciones de lectura (docs/decisiones/0004 D4 y 0005):
 * - Correlación: GR con relleno solo dentro de la curva (del borde izquierdo al valor), arena o arcilla según el
 *   corte, y curva de respaldo; caliper vs. trépano con relleno de derrumbe comparando VALORES
 *   (CALI > BS), que sigue bien aunque el usuario cambie la escala de una de las dos.
 * - Resistividad en log 0,2–2000 por décadas; profunda roja (encima de las demás).
 * - Dos juegos: `BUILTIN_LAYOUTS` (perfil clásico, el de fábrica) y `MODERN_LAYOUTS` (estilo «Moderno»), ver abajo.
 * - Densidad–neutrón en escalas compatibles (RHOB 1,95–2,95; NPHI 0,45 → −0,15): cruce de gas en amarillo donde la
 *   densidad queda a la izquierda del neutrón; separación de arcilla donde el neutrón queda a la izquierda.
 * - Las curvas se dibujan en el orden listado: la última queda encima.
 */
import type { FillSpec, StackSpec, TrackSpec } from '../core/display';
import type { WorkspaceId } from '../core/workspaces';
import { DEFAULT_LOOK, type ViewerLookId } from './look';
import { guard, type OverlayTrackContext, type ViewerOverlay } from './overlay';

const RESISTIVITY_SCALE = { kind: 'log', min: 0.2, max: 2000 } as const;

/**
 * Relleno de la resistividad mojada (F16): entre R0 (a) y Rt (b), hidrocarburo donde R0 < Rt. Compara VALORES, así
 * sigue bien aunque el usuario cambie la escala de una de las dos. Opacidad moderada: no tapa las curvas ni la grilla.
 */
export const R0_FILL: FillSpec = { kind: 'between', a: 'R0', b: 'RT', aLeft: 'hydrocarbon', compare: 'value', opacity: 0.6 };

/**
 * GR de correlación: solo el interior de la curva (borde izquierdo → valor). Arena si la lectura queda del lado
 * limpio del corte y arcilla si queda del lado sucio. El otro lado de la pista queda vacío.
 */
export const GR_LITHOLOGY_FILL: FillSpec = { kind: 'lithology', curve: 'GR', side: 'left', clean: 'sand', dirty: 'shale', opacity: 1 };

/**
 * Columna volumétrica (de izquierda a derecha, como ELAN/Techlog): arcilla = VSH, matriz = 1 − VSH − PHIE y la
 * porosidad PHIE partida en agua = PHIE·SW e hidrocarburo = PHIE·(1 − SW). Cuando existen MOS y SHR (ADR 0091),
 * hidrocarburo se parte opcionalmente en móvil (PHIE·MOS) y residual (PHIE·(1 − SXO)); en pozos sin RXO o en
 * muestras con RXO = NaN el padre `hydrocarbon` se dibuja entero sin huecos falsos. Nunca usa IGR como VSH.
 */
export const VOLUMETRIC_STACK: StackSpec = {
  components: [
    { id: 'shale', label: 'Arcilla', fill: 'shale', factors: [{ role: 'VSH' }] },
    { id: 'matrix', label: 'Matriz', fill: 'sand', rest: true, partialLabel: 'Resto sin partir', partialShort: 'Resto', partialFill: 'undivided' },
    {
      id: 'pore',
      label: 'Porosidad',
      fill: 'pore',
      factors: [{ role: 'PHIE' }],
      children: [
        { id: 'water', label: 'Agua', fill: 'water', factors: [{ role: 'SW' }] },
        {
          id: 'hydrocarbon',
          label: 'Hidrocarburo',
          short: 'Hidroc.',
          fill: 'hydrocarbon',
          factors: [{ role: 'SW', complement: true }],
          childrenMode: 'proportional',
          children: [
            { id: 'movable-hc', label: 'Hidrocarburo móvil', short: 'HC móvil', fill: 'movableHydrocarbon', factors: [{ role: 'MOS' }], optional: true },
            { id: 'residual-hc', label: 'Hidrocarburo residual', short: 'HC resid.', fill: 'residualHydrocarbon', factors: [{ role: 'SHR' }], optional: true },
          ],
        },
      ],
    },
  ],
};

/**
 * Escala de la pista «RMN» (0019): 0,5 → 0 v/v de izquierda a derecha, la convención del CMR y la misma orientación
 * que las porosidades del proyecto (PHIE, NPHI: más porosidad a la izquierda). La comparten las cuatro curvas para
 * que las áreas entre ellas sean volúmenes y la PHIE de densidad–neutrón se lea contra la de RMN.
 */
export const NMR_SCALE = { scale: 'linear', min: 0, max: 0.5, reversed: true } as const;

/** Color de la PHIE de densidad–neutrón en la pista «RMN» (el visor le garantiza contraste en claro y oscuro). */
export const NMR_PHIE_COLOR = '#dc2626';

/**
 * Pista «RMN» (docs/decisiones/0019): partición de la porosidad de RMN desde el borde derecho (φ = 0):
 * agua irreducible (borde → BVI_NMR, azul), fluido libre (BVI_NMR → PHIE_NMR, amarillo) y agua ligada a la arcilla
 * (PHIE_NMR → PHIT_NMR, gris). Los rellenos entre curvas comparan VALORES, así siguen bien si el usuario cambia la
 * escala. Encima, la PHIE de densidad–neutrón como línea roja gruesa: donde queda a la izquierda de PHIE_NMR (más
 * porosidad que la RMN) está el déficit de RMN (gas, crudo pesado o microporosidad; bandera en «Indicadores»).
 */
export const NMR_TRACK: TrackSpec = {
  id: 'nmr',
  title: 'RMN',
  kind: 'curves',
  width: 1.1,
  curves: [
    { select: { role: 'BVI_NMR' }, style: NMR_SCALE },
    { select: { role: 'PHIT_NMR' }, style: NMR_SCALE },
    { select: { role: 'PHIE_NMR' }, style: NMR_SCALE },
    // Roja (y no el azul de PHIE en el resto del visor): tiene que leerse sobre el azul del BVI, el amarillo del fluido
    // libre y el gris del agua ligada. Es la convención de las pistas CMR para la porosidad de densidad–neutrón.
    { select: { role: 'PHIE' }, style: { ...NMR_SCALE, width: 2, color: NMR_PHIE_COLOR } },
  ],
  fills: [
    { kind: 'edge', curve: 'BVI_NMR', side: 'right', fill: 'capillaryWater', opacity: 1 },
    { kind: 'between', a: 'BVI_NMR', b: 'PHIE_NMR', aLeft: 'freeFluid', compare: 'value', opacity: 1 },
    { kind: 'between', a: 'PHIE_NMR', b: 'PHIT_NMR', aLeft: 'clayBoundWater', compare: 'value', opacity: 1 },
  ],
  emptyHint: 'Sin resonancia magnética en este pozo.',
};

/** Dónde se calcula cada entrada de la pila volumétrica (para el estado vacío). */
export const STACK_ROLE_HINTS: Readonly<Record<string, string>> = { VSH: 'paso Arcilla', PHIE: 'paso Porosidad', SW: 'paso Saturación' };

/**
 * Plantillas del estilo «Moderno» (docs/decisiones/0067): las de fábrica hasta la versión con perfil clásico, salvo
 * el GR de Correlación, que en los dos estilos pinta solo dentro de la curva. Sw con hidrocarburo en la misma pista
 * que PHIE y BVW.
 */
export const MODERN_LAYOUTS: Readonly<Record<WorkspaceId, readonly TrackSpec[]>> = {
  petrophysics: [
    {
      id: 'correlation',
      title: 'Correlación',
      kind: 'curves',
      curves: [{ select: { role: 'BS' } }, { select: { role: 'CALI' } }, { select: { role: 'SP' } }, { select: { role: 'GR' }, style: { wrap: true } }],
      fills: [
        GR_LITHOLOGY_FILL,
        { kind: 'between', a: 'BS', b: 'CALI', aLeft: 'washout', compare: 'value', opacity: 1 },
      ],
      emptyHint: 'Asigná GR, SP o caliper a alguna curva del pozo.',
    },
    { id: 'depth', title: 'Prof.', kind: 'depth' },
    {
      id: 'resistivity',
      title: 'Resistividad',
      kind: 'curves',
      scale: RESISTIVITY_SCALE,
      curves: [{ select: { role: 'RXO' } }, { select: { unassigned: 'resistivity' } }, { select: { role: 'RA10' } }, { select: { role: 'RA20' } }, { select: { role: 'RA30' } }, { select: { role: 'RS' } }, { select: { role: 'RM' } }, { select: { role: 'R0' } }, { select: { role: 'RT' } }],
      // R0 (resistividad mojada, F16) antes de Rt: la profunda queda encima. Donde Rt > R0 (comparando valores, no la
      // posición) hay hidrocarburo: el relleno aparece solo ahí y solo si el pozo tiene PHIE y Rw para calcular R0.
      fills: [R0_FILL],
      emptyHint: 'Sin resistividades: asigná Rt (AT90, ILD…) en la lista de curvas.',
    },
    {
      id: 'porosity',
      title: 'Densidad · neutrón',
      kind: 'curves',
      width: 1.1,
      // PE y DRHO más finos: acompañan, no compiten con el par densidad–neutrón.
      curves: [{ select: { role: 'DRHO' }, style: { width: 1 } }, { select: { role: 'PEF' }, style: { width: 1 } }, { select: { role: 'NPHI' } }, { select: { role: 'RHOB' } }],
      fills: [{ kind: 'between', a: 'RHOB', b: 'NPHI', aLeft: 'gasCrossover', bLeft: 'shaleCrossover', opacity: 1 }],
      emptyHint: 'Sin densidad ni neutrón en este pozo.',
    },
    { id: 'sonic', title: 'Sónico', kind: 'curves', width: 0.8, curves: [{ select: { role: 'DT' } }, { select: { role: 'DTS' } }], emptyHint: 'Sin sónico en este pozo.' },
    {
      id: 'computed',
      title: 'Interpretación',
      kind: 'curves',
      // IGR continua en su propia pista (la paleta la raya para distinguirla de GR cuando comparten pista).
      curves: [{ select: { role: 'VSH' } }, { select: { role: 'IGR' }, style: { line: 'solid' } }],
      fills: [
        { kind: 'edge', curve: 'IGR', side: 'left', fill: 'shale', opacity: 0.35 },
        { kind: 'edge', curve: 'VSH', side: 'left', fill: 'shale', opacity: 0.6 },
      ],
      // Sin recolector: juntar todo lo calculado la saturaba con más de 20 curvas auxiliares (distancia a la arcilla,
      // desajuste de la inversión, FZI…). Esas siguen disponibles en «Armar pistas» y en sus propias pistas.
      emptyHint: 'Las curvas calculadas aparecen acá. Empezá por el paso Arcilla.',
    },
    {
      id: 'saturation',
      title: 'Porosidad · Sw',
      kind: 'curves',
      curves: [{ select: { role: 'BVW' } }, { select: { role: 'SW' } }, { select: { role: 'SWI' }, style: { line: 'dashed' } }, { select: { role: 'PHIE' } }],
      fills: [{ kind: 'edge', curve: 'SW', side: 'left', fill: 'hydrocarbon', opacity: 0.6 }],
      hideWhenEmpty: true,
    },
    { id: 'volumetric', title: 'Litología', kind: 'stack', width: 0.85, stack: VOLUMETRIC_STACK },
    { id: 'permeability', title: 'Permeabilidad', kind: 'curves', width: 0.8, scale: { kind: 'log', min: 0.01, max: 10000 }, curves: [{ select: { role: 'PERM' } }], hideWhenEmpty: true },
    { id: 'flags', title: 'Banderas', kind: 'flags', collect: 'flags', hideWhenEmpty: true },
    {
      id: 'indicators',
      title: 'Indicadores',
      kind: 'flags',
      // Banderas de los indicadores automáticos (fase 7c, 0017): gas, arcilla, carbón y derrumbe. Van por rol, así
      // el recolector de «Banderas» no las duplica.
      // El déficit de RMN (0019) va al final: es una alerta a contrastar con el cruce de gas.
      curves: [
        { select: { role: 'IND_GAS' } },
        { select: { role: 'IND_SHALE' } },
        { select: { role: 'IND_COAL' } },
        { select: { role: 'IND_WASHOUT' } },
        { select: { role: 'IND_NMR_DEFICIT' } },
      ],
      hideWhenEmpty: true,
    },
  ],
  geology: [
    {
      id: 'spectral',
      title: 'GR espectral',
      kind: 'curves',
      curves: [{ select: { role: 'POTA' } }, { select: { role: 'THOR' } }, { select: { role: 'URAN' } }, { select: { role: 'CGR' } }, { select: { role: 'GR' }, style: { wrap: true } }],
      fills: [{ kind: 'edge', curve: 'GR', side: 'left', fill: 'shale', opacity: 0.3 }],
      emptyHint: 'Sin rayos gamma en este pozo.',
    },
    { id: 'depth', title: 'Prof.', kind: 'depth' },
    {
      id: 'lithology',
      title: 'Litología',
      kind: 'curves',
      width: 1.1,
      curves: [{ select: { role: 'PEF' } }, { select: { role: 'NPHI' } }, { select: { role: 'RHOB' } }],
      fills: [{ kind: 'between', a: 'RHOB', b: 'NPHI', aLeft: 'gasCrossover', bLeft: 'shaleCrossover', opacity: 1 }],
      emptyHint: 'Sin densidad, neutrón ni PE en este pozo.',
    },
    { id: 'sonic', title: 'Sónico', kind: 'curves', width: 0.8, curves: [{ select: { role: 'DT' } }, { select: { role: 'DTS' } }], emptyHint: 'Sin sónico en este pozo.' },
    NMR_TRACK,
    { id: 'computed', title: 'Interpretación', kind: 'curves', curves: [{ select: { role: 'IGR' }, style: { line: 'solid' } }], collect: 'computed', collectFrom: 'geology', hideWhenEmpty: true },
    { id: 'flags', title: 'Banderas', kind: 'flags', collect: 'flags', hideWhenEmpty: true },
  ],
};

const modernPetro = MODERN_LAYOUTS.petrophysics;

/**
 * Plantillas de FÁBRICA: perfil clásico (docs/decisiones/0067). Las mismas pistas que «Moderno» salvo:
 * - Correlación: el mismo relleno que «Moderno» (solo dentro de la curva, arena o arcilla según el corte).
 * - Interpretación: solo el relleno de arcilla de VSH (sin el de IGR debajo).
 * - «Porosidad · Sw» con el relleno clásico de BVW: entre PHIE y BVW, hidrocarburo; entre BVW y cero, agua (en lugar
 *   del relleno de hidrocarburo de Sw de «Moderno»). Compara VALORES (sigue bien si el usuario cambia la escala de una);
 *   PHIE y BVW comparten la escala del catálogo (0,4 → 0) y SW queda encima con la suya (1 → 0), sin relleno. La
 *   misma pista y el mismo id que en «Moderno»: no suma ancho al perfil.
 * Lo demás (colores, grosores, zonas, tramas, encabezados) lo pone el estilo del visor (look.ts), no la plantilla.
 */
export const BUILTIN_LAYOUTS: Readonly<Record<WorkspaceId, readonly TrackSpec[]>> = {
  petrophysics: modernPetro.flatMap((t): TrackSpec[] => {
    if (t.id === 'correlation') {
      return [{
        ...t,
        fills: [
          GR_LITHOLOGY_FILL,
          { kind: 'between', a: 'BS', b: 'CALI', aLeft: 'washout', compare: 'value', opacity: 1 },
        ],
      }];
    }
    if (t.id === 'saturation') {
      return [
        {
          ...t,
          fills: [
            // a = BVW, b = PHIE: donde BVW < PHIE (por valor) está el volumen de hidrocarburo, PHIE − BVW = φ·(1 − Sw).
            { kind: 'between', a: 'BVW', b: 'PHIE', aLeft: 'hydrocarbon', compare: 'value', opacity: 1 },
            // De BVW a cero: el agua (φ·Sw). Línea base en 0, del lado que quede según la escala.
            { kind: 'baseline', curve: 'BVW', value: 0, left: 'water', right: 'water', opacity: 1 },
          ],
        },
      ];
    }
    if (t.id === 'computed') {
      // Un solo relleno de arcilla (el de VSH): dos rellenos superpuestos (IGR y VSH) oscurecen la pista.
      return [{ ...t, fills: [{ kind: 'edge', curve: 'VSH', side: 'left', fill: 'shale', opacity: 1 }] }];
    }
    return [t];
  }),
  geology: MODERN_LAYOUTS.geology,
};

/** Plantillas de fábrica por estilo del visor. */
export const FACTORY_LAYOUTS: Readonly<Record<ViewerLookId, Readonly<Record<WorkspaceId, readonly TrackSpec[]>>>> = {
  classic: BUILTIN_LAYOUTS,
  modern: MODERN_LAYOUTS,
};

/** Pistas de fábrica de un espacio con un estilo (por defecto, el de fábrica). */
export const factoryLayout = (workspace: WorkspaceId, look: ViewerLookId = DEFAULT_LOOK): readonly TrackSpec[] => FACTORY_LAYOUTS[look][workspace];

/**
 * Pistas de un espacio de trabajo: las propias del proyecto o las de fábrica del estilo elegido. Las propias se
 * conservan con cualquier estilo (un proyecto guardado con su plantilla la sigue viendo; cambia solo el dibujo).
 */
export function layoutFor(workspace: WorkspaceId, custom: Readonly<Record<string, readonly TrackSpec[]>> | undefined, look: ViewerLookId = DEFAULT_LOOK): readonly TrackSpec[] {
  return custom?.[workspace] ?? factoryLayout(workspace, look);
}

/** Id de la pista propia de una superposición. */
export const overlayTrackId = (overlayId: string): string => `ov:${overlayId}`;

/** Contexto para resolver las pistas propias dinámicas: pozo activo, interpretación opcional y ajustes por superposición. */
export interface OverlayTracksContext {
  well: OverlayTrackContext['well'] | null;
  interpretation?: OverlayTrackContext['interpretation'];
  settings?: Readonly<Record<string, Readonly<Record<string, string | number | boolean>>>>;
}

const scaleSpec = (sc: { kind: 'linear' | 'log'; min: number; max: number; reversed?: boolean }): NonNullable<TrackSpec['scale']> => ({
  kind: sc.kind,
  min: sc.min,
  max: sc.max,
  ...(sc.reversed !== undefined ? { reversed: sc.reversed } : {}),
});

/**
 * Suma a un juego de pistas las pistas propias de las superposiciones (`overlay.track`) que no estén ya, en el lugar
 * que piden (`after`), y quita las pistas 'overlay' cuya superposición no existe (un proyecto guardado con un módulo
 * que esta versión no tiene). Con `ctx`, las pistas con `track.resolve` toman su escala, unidad y título del pozo
 * (si `resolve` devuelve null, la pista no se muestra). Puro.
 */
/** Genera cualquier pista aportada por un módulo, sin conocer su identidad ni importar su carpeta. */
export function contributedTrack(overlay: ViewerOverlay): TrackSpec {
  const d = overlay.track!;
  return d.spec ?? { id: overlayTrackId(overlay.id), title: d.title, kind: 'overlay', overlayId: overlay.id, width: d.width ?? 1, scale: scaleSpec(d.scale), ...(d.unit !== undefined ? { unit: d.unit } : {}) };
}

export function withOverlayTracks(layout: readonly TrackSpec[], overlays: readonly ViewerOverlay[], workspace: string, ctx?: OverlayTracksContext): TrackSpec[] {
  const ids = new Set(overlays.map((o) => o.id));
  /** Estado dinámico por superposición (undefined = sin `resolve` o sin contexto; null = ocultar la pista). */
  const states = new Map<string, ReturnType<NonNullable<NonNullable<ViewerOverlay['track']>['resolve']>> | undefined>();
  for (const o of overlays) {
    const r = o.track?.resolve;
    if (!r || !ctx) continue;
    const well = ctx.well;
    const st = well
      ? guard(o.id, 'track.resolve', () =>
          r({
            well,
            ...(ctx.interpretation ? { interpretation: ctx.interpretation } : {}),
            settings: ctx.settings?.[o.id] ?? {},
          }),
        )
      : null;
    const ok = st === null || (st !== undefined && st.scale && st.scale.max > st.scale.min && (st.scale.kind !== 'log' || st.scale.min > 0));
    states.set(o.id, ok ? st : undefined);
  }
  const out: TrackSpec[] = [];
  for (const t of layout) {
    const owner = overlays.find(o => o.track?.spec?.id === t.id);
    if (t.kind !== 'overlay' && !owner) {
      out.push(t);
      continue;
    }
    const ownerId = owner?.id ?? t.overlayId;
    if (ownerId === undefined || !ids.has(ownerId)) continue;
    const st = states.get(ownerId);
    if (st === null) continue;
    out.push(st ? { ...t, scale: scaleSpec(st.scale), ...(st.unit !== undefined ? { unit: st.unit } : {}), ...(st.title ? { title: st.title } : {}) } : t);
  }
  for (const o of overlays) {
    const d = o.track;
    if (!d || (d.workspaces && !d.workspaces.includes(workspace))) continue;
    if (layout.some((t) => t.id === contributedTrack(o).id || (t.kind === 'overlay' && t.overlayId === o.id))) continue;
    const st = states.get(o.id);
    if (st === null) continue;
    const unit = st?.unit ?? d.unit;
    const spec: TrackSpec = {
      ...contributedTrack(o),
      title: st?.title ?? contributedTrack(o).title,
      scale: scaleSpec(st?.scale ?? d.scale),
      ...(unit !== undefined ? { unit } : {}),
    };
    const at = d.after ? out.findIndex((t) => t.id === d.after) : -1;
    if (at >= 0) out.splice(at + 1, 0, spec);
    else out.push(spec);
  }
  return out;
}
