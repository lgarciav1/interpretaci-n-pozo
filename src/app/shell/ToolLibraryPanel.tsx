/**
 * Biblioteca de herramientas (I01, ADR 0101): reemplaza el menú «Más» del riel con un catálogo agrupado,
 * buscador instantáneo, recientes por pozo y fijado persistente al riel lateral.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { registry } from '../../modules';
import { EmptyState, Icon, IconButton } from '../../ui';
import { listCommands } from '../../ui/commands';
import type { DockPanelDef } from '../../ui/dockPanel';
import { selectActiveEntry, useProject } from '../store/project';
import { useUi } from '../store/ui';
import { DOCK_PANELS } from './dockPanels';
import { IS_MAC } from './historyActions';
import { usePanelBadges } from './PanelHost';
import { buildLibrarySections, type LibraryToolItem } from './toolLibrary';
import { readWellToolPrefs, useToolLibrary } from './toolLibraryStore';

function ToolRow({
  item,
  active,
  badge,
  onOpen,
  onTogglePin,
}: {
  item: LibraryToolItem;
  active: boolean;
  badge: ReactNode;
  onOpen(id: string): void;
  onTogglePin(id: string): void;
}) {
  const { panel, description, shortcut, pinned, required } = item;
  const hasBadge = badge !== null && badge !== undefined && badge !== false;
  return (
    <li className={`tool-lib__row${active ? ' is-active' : ''}`} data-testid={`tool-row-${panel.id}`}>
      <button type="button" className="tool-lib__open" onClick={() => onOpen(panel.id)}>
        <span className="tool-lib__icon" aria-hidden="true">
          <Icon name={panel.icon} size={16} />
        </span>
        <span className="tool-lib__text">
          <span className="tool-lib__head">
            <span className="tool-lib__name">{panel.title}</span>
            {hasBadge && <span className="tool-lib__badge num">{badge}</span>}
            {shortcut && <kbd className="ui-kbd tool-lib__kbd">{shortcut}</kbd>}
          </span>
          <span className="tool-lib__desc">{description}</span>
        </span>
      </button>
      <IconButton
        icon="pin"
        size="sm"
        className={`tool-lib__pin${pinned ? ' is-pinned' : ''}`}
        aria-pressed={pinned}
        disabled={required}
        label={
          required
            ? `${panel.title}: siempre fija en el riel (obligatoria del TP)`
            : pinned
              ? `Quitar ${panel.title} del riel`
              : `Fijar ${panel.title} al riel`
        }
        data-testid={`tool-pin-${panel.id}`}
        onClick={() => onTogglePin(panel.id)}
      />
    </li>
  );
}

export function ToolLibraryPanel({ panels = DOCK_PANELS }: { panels?: readonly DockPanelDef[] }) {
  const [query, setQuery] = useState('');
  const wellId = useProject((s) => selectActiveEntry(s)?.well.id ?? null);
  const dockTab = useUi((s) => s.dockTab);
  const sideView = useUi((s) => s.sideView);
  const openPanel = useUi((s) => s.openPanel);
  const badges = usePanelBadges();
  const badgeById = new Map(DOCK_PANELS.map((p, i) => [p.id, badges[i]]));

  const toolVersion = useToolLibrary((s) => s.version);
  const togglePin = useToolLibrary((s) => s.togglePin);
  const recordRecent = useToolLibrary((s) => s.recordRecent);

  const prefs = readWellToolPrefs(wellId, toolVersion);
  const commands = useMemo(() => listCommands(), [sideView]);
  const library = useMemo(
    () =>
      buildLibrarySections(panels, {
        query,
        pinnedIds: prefs.pinned,
        recentIds: prefs.recent,
        modules: registry.modules,
        commands,
        isMac: IS_MAC,
      }),
    [panels, query, prefs.pinned, prefs.recent, commands],
  );

  const open = (id: string) => {
    recordRecent(wellId, id);
    openPanel(id);
  };

  return (
    <div className="tool-lib" data-testid="tool-library">
      <header className="side-panels__head">
        <Icon name="grid" size={15} />
        <h2 className="side-panels__title">Biblioteca de herramientas</h2>
        <span className="shell-spacer" />
        <span className="tool-lib__count num">{panels.length}</span>
      </header>

      <div className="tool-lib__search">
        <Icon name="search" size={14} className="tool-lib__search-icon" />
        <input
          type="search"
          className="tool-lib__input"
          value={query}
          placeholder="Buscar herramienta, gráfico o tabla…"
          aria-label="Buscar en la biblioteca de herramientas"
          data-testid="tool-library-search"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.stopPropagation();
              setQuery('');
            }
          }}
        />
        {query && (
          <IconButton icon="x" size="sm" label="Limpiar búsqueda" onClick={() => setQuery('')} />
        )}
      </div>

      <div className="shell-side__scroll tool-lib__body">
        {library.recent.length > 0 && (
          <section className="tool-lib__group" aria-label="Recientes en este pozo">
            <h3 className="ui-overline tool-lib__group-title">Recientes en este pozo</h3>
            <ul className="tool-lib__list">
              {library.recent.map((item) => (
                <ToolRow
                  key={`recent-${item.panel.id}`}
                  item={item}
                  active={sideView === 'panels' && dockTab === item.panel.id}
                  badge={badgeById.get(item.panel.id)}
                  onOpen={open}
                  onTogglePin={(id) => togglePin(wellId, id)}
                />
              ))}
            </ul>
          </section>
        )}

        {library.groups.map((group) => (
          <section key={group.id} className="tool-lib__group" aria-label={group.label} data-testid={`tool-group-${group.id}`}>
            <h3 className="ui-overline tool-lib__group-title">{group.label}</h3>
            <ul className="tool-lib__list">
              {group.items.map((item) => (
                <ToolRow
                  key={item.panel.id}
                  item={item}
                  active={sideView === 'panels' && dockTab === item.panel.id}
                  badge={badgeById.get(item.panel.id)}
                  onOpen={open}
                  onTogglePin={(id) => togglePin(wellId, id)}
                />
              ))}
            </ul>
          </section>
        ))}

        {library.total === 0 && (
          <EmptyState
            size="sm"
            icon="search"
            title="Sin herramientas coincidentes"
            description="Probá con otro término o limpiá el buscador."
          />
        )}
      </div>
    </div>
  );
}
