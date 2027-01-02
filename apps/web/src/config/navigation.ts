import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlineOutlined';
import HomeWorkOutlinedIcon from '@mui/icons-material/HomeWorkOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import SettingsIcon from '@mui/icons-material/Settings';
import type { ShellNavigation } from '@marinoscar/platform-web/shell/headless';

import { sliceConsolePermissions } from '../slices/manifest';
import { ADMIN_SECTIONS } from './adminSections';
import { USER_SETTINGS_SECTIONS } from './userSettingsSections';

/**
 * The app's navigation, declared once: the platform shell's rail, bottom bar
 * and user menu draw these, the compact AppBar
 * drills into the two settings hubs, and the rail lists the admin cards on
 * `/admin/*` (Console mode). Every `permission` is the exact string the API
 * enforces; the Console shows for anyone who can open one of its cards.
 */
export const NAVIGATION: ShellNavigation<'ask' | 'inventory' | 'properties' | 'settings' | 'console'> = {
  destinations: [
    // The daily destinations come first: a phone's bottom bar draws the first
    // three and puts the rest under "More". Add a later destination (Care,
    // Money, Projects, Documents, Inbox) only when its epic ships something real.
    { key: 'ask', label: 'Ask', compactLabel: 'Ask', Icon: ChatBubbleOutlineIcon, path: '/' },
    { key: 'inventory', label: 'Inventory', compactLabel: 'Inventory', Icon: Inventory2OutlinedIcon, path: '/inventory', permission: 'inventory:read' },
    { key: 'properties', label: 'Properties', compactLabel: 'Properties', Icon: HomeWorkOutlinedIcon, path: '/properties', permission: 'places:read' },
    { key: 'settings', label: 'Settings', compactLabel: 'Settings', Icon: SettingsIcon, path: '/settings' },
    {
      key: 'console',
      label: 'Administration',
      compactLabel: 'Admin',
      Icon: AdminPanelSettingsIcon,
      path: '/admin/settings',
      anyPermission: ['system_settings:read', 'users:read', 'org_members:read', 'organizations:read', 'jobs:read', ...sliceConsolePermissions],
      pinned: true,
    },
  ],
  destinationRoutes: { ask: ['/'], inventory: ['/inventory', '/search', '/capture', '/review', '/put-away'], properties: ['/properties'], settings: ['/settings'], console: ['/admin'] },
  settingsSurfaces: [
    { sections: ADMIN_SECTIONS, hubPath: '/admin/settings', hubTitle: 'Administration' },
    { sections: USER_SETTINGS_SECTIONS, hubPath: '/settings', hubTitle: 'Settings' },
  ],
  console: { prefix: '/admin', sections: ADMIN_SECTIONS, back: { label: 'Back to Inventra', path: '/' } },
};
