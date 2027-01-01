import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Box, Chip, Typography } from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';

import type { Place, Property } from './api';
import { childrenOf, isArchived, lineage, placeIndex } from './tree';

export interface PlaceTreeProps {
  property: Property;
  /** The places to show, parents before children. */
  places: Place[];
  /** Null: the property itself. */
  selectedId: string | null;
  onSelect: (placeId: string | null) => void;
}

interface Node {
  /** Null: the property (the root). */
  id: string | null;
  name: string;
  level: number;
  parentId: string | null;
  hasChildren: boolean;
  place?: Place;
}

const ROOT = 'root';

/**
 * The property's places as a keyboard tree: Up and Down move, Right opens, Left
 * closes or goes to the parent, Enter selects, Escape goes up one level.
 */
export function PlaceTree({ property, places, selectedId, onSelect }: PlaceTreeProps) {
  const index = placeIndex(places);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [focused, setFocused] = useState<string>(selectedId ?? ROOT);
  const items = useRef(new Map<string, HTMLLIElement>());

  // Whatever is selected (a deep link, a new move) is visible and in the tab order.
  useEffect(() => {
    setFocused(selectedId ?? ROOT);
    if (selectedId === null) return;
    const ancestors = lineage(placeIndex(places), selectedId).slice(0, -1);
    setClosed((current) => {
      if (!ancestors.some((place) => current.has(place.id))) return current;
      const next = new Set(current);
      ancestors.forEach((place) => next.delete(place.id));
      return next;
    });
    // `places.length`, not `places`: a re-render must not steal the keyboard position.
  }, [selectedId, places.length]);

  const nodes: Node[] = [{ id: null, name: property.name, level: 1, parentId: null, hasChildren: places.length > 0 }];
  const walk = (parentId: string | null, level: number) => {
    for (const place of childrenOf(places, parentId)) {
      const hasChildren = childrenOf(places, place.id).length > 0;
      nodes.push({ id: place.id, name: place.name, level, parentId: place.parentId, hasChildren, place });
      if (!closed.has(place.id)) walk(place.id, level + 1);
    }
  };
  walk(null, 2);

  const focus = (id: string | null) => {
    setFocused(id ?? ROOT);
    items.current.get(id ?? ROOT)?.focus();
  };
  const toggle = (id: string, open: boolean) =>
    setClosed((current) => {
      const next = new Set(current);
      if (open) next.delete(id);
      else next.add(id);
      return next;
    });

  const onKeyDown = (event: KeyboardEvent, node: Node, position: number) => {
    const isOpen = node.id === null || !closed.has(node.id);
    switch (event.key) {
      case 'ArrowDown':
        if (position < nodes.length - 1) focus(nodes[position + 1]!.id);
        break;
      case 'ArrowUp':
        if (position > 0) focus(nodes[position - 1]!.id);
        break;
      case 'Home':
        focus(nodes[0]!.id);
        break;
      case 'End':
        focus(nodes[nodes.length - 1]!.id);
        break;
      case 'ArrowRight':
        if (node.hasChildren && !isOpen) toggle(node.id!, true);
        else if (node.hasChildren) focus(nodes[position + 1]!.id);
        break;
      case 'ArrowLeft':
        if (node.id !== null && node.hasChildren && isOpen) toggle(node.id, false);
        else if (node.id !== null) focus(node.parentId);
        break;
      case 'Enter':
      case ' ':
        onSelect(node.id);
        break;
      case 'Escape':
        if (node.id === null) return;
        focus(node.parentId);
        onSelect(node.parentId);
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const visibleFocus = nodes.some((node) => (node.id ?? ROOT) === focused) ? focused : ROOT;

  return (
    <Box component="ul" role="tree" aria-label="Places" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {nodes.map((node, position) => {
        const key = node.id ?? ROOT;
        const selected = node.id === selectedId;
        const isOpen = node.id === null || !closed.has(node.id);
        const archived = node.id !== null && isArchived(index, node.id);
        const Icon = node.id === null ? HomeOutlinedIcon : node.place?.kind === 'room' || node.place?.kind === 'outdoor' ? PlaceOutlinedIcon : Inventory2OutlinedIcon;
        return (
          <Box
            component="li"
            key={key}
            ref={(element: HTMLLIElement | null) => {
              if (element) items.current.set(key, element);
              else items.current.delete(key);
            }}
            role="treeitem"
            aria-level={node.level}
            aria-selected={selected}
            aria-expanded={node.hasChildren ? isOpen : undefined}
            aria-label={archived ? `${node.name}, archived` : node.name}
            tabIndex={key === visibleFocus ? 0 : -1}
            onFocus={() => setFocused(key)}
            onKeyDown={(event: KeyboardEvent) => onKeyDown(event, node, position)}
            onClick={() => onSelect(node.id)}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              minHeight: 44,
              pr: 1,
              pl: `${(node.level - 1) * 16}px`,
              borderRadius: 2,
              cursor: 'pointer',
              bgcolor: selected ? 'action.selected' : undefined,
              color: selected ? 'primary.main' : archived ? 'text.secondary' : 'text.primary',
              '&:hover': { bgcolor: selected ? 'action.selected' : 'action.hover' },
              '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
            }}
          >
            {/* The arrow is for a pointer; the keyboard uses Left and Right. */}
            <Box
              aria-hidden
              onClick={(event) => {
                if (node.id === null || !node.hasChildren) return;
                event.stopPropagation();
                toggle(node.id, !isOpen);
              }}
              sx={{ width: 28, alignSelf: 'stretch', display: 'grid', placeItems: 'center', flexShrink: 0 }}
            >
              {node.id !== null && node.hasChildren && (isOpen ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />)}
            </Box>
            <Icon fontSize="small" />
            <Typography component="span" sx={{ flexGrow: 1, minWidth: 0, overflowWrap: 'anywhere', fontWeight: 600 }}>
              {node.name}
            </Typography>
            {archived && <Chip label="Archived" size="small" variant="outlined" />}
          </Box>
        );
      })}
    </Box>
  );
}
