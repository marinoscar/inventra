import BatteryFullOutlinedIcon from '@mui/icons-material/BatteryFullOutlined';
import BlenderOutlinedIcon from '@mui/icons-material/BlenderOutlined';
import BuildOutlinedIcon from '@mui/icons-material/BuildOutlined';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import ChairOutlinedIcon from '@mui/icons-material/ChairOutlined';
import DevicesOtherOutlinedIcon from '@mui/icons-material/DevicesOtherOutlined';
import FilterAltOutlinedIcon from '@mui/icons-material/FilterAltOutlined';
import HandymanOutlinedIcon from '@mui/icons-material/HandymanOutlined';
import HardwareOutlinedIcon from '@mui/icons-material/HardwareOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import KitchenOutlinedIcon from '@mui/icons-material/KitchenOutlined';
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined';
import { CATEGORIES } from '@app/shared';

const ICONS: Record<string, typeof CategoryOutlinedIcon> = {
  lightbulb: LightbulbOutlinedIcon,
  battery: BatteryFullOutlinedIcon,
  filter: FilterAltOutlinedIcon,
  tool: BuildOutlinedIcon,
  hardware: HardwareOutlinedIcon,
  supplies: Inventory2OutlinedIcon,
  appliance: BlenderOutlinedIcon,
  kitchen: KitchenOutlinedIcon,
  furniture: ChairOutlinedIcon,
  electronics: DevicesOtherOutlinedIcon,
  general: HandymanOutlinedIcon,
};

/** The icon that stands for a thing with no picture: its category's, never a stock photo. */
export function categoryIcon(categoryId: string | null | undefined): typeof CategoryOutlinedIcon {
  const icon = CATEGORIES.find((category) => category.id === categoryId)?.icon;
  return ICONS[icon ?? 'general'] ?? CategoryOutlinedIcon;
}
