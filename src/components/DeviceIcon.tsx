import {
  AirVent,
  Blinds,
  Briefcase,
  Camera,
  Coffee,
  Fan,
  Film,
  Lightbulb,
  Lock,
  Moon,
  Plug,
  Shield,
  Sun,
  Thermometer,
  ToggleRight,
} from 'lucide-react';
import type { DeviceCategory, SmartScene } from '../types/smartHome';

interface DeviceIconProps {
  category: DeviceCategory;
  className?: string;
}

export function DeviceIcon({ category, className = 'w-5 h-5' }: DeviceIconProps) {
  switch (category) {
    case 'light':
      return <Lightbulb className={className} />;
    case 'switch':
      return <ToggleRight className={className} />;
    case 'plug':
      return <Plug className={className} />;
    case 'climate':
      return <AirVent className={className} />;
    case 'fan':
      return <Fan className={className} />;
    case 'curtain':
      return <Blinds className={className} />;
    case 'sensor':
      return <Thermometer className={className} />;
    case 'camera':
      return <Camera className={className} />;
    case 'lock':
      return <Lock className={className} />;
    default:
      return <ToggleRight className={className} />;
  }
}

interface SceneIconProps {
  icon: SmartScene['icon'];
  className?: string;
}

export function SceneIcon({ icon, className = 'w-5 h-5' }: SceneIconProps) {
  switch (icon) {
    case 'sun':
      return <Sun className={className} />;
    case 'moon':
      return <Moon className={className} />;
    case 'film':
      return <Film className={className} />;
    case 'briefcase':
      return <Briefcase className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'coffee':
      return <Coffee className={className} />;
    default:
      return <Sun className={className} />;
  }
}
