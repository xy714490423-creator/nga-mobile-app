import type { WallpaperPresetId } from './ngaTheme';

export interface CatgirlWallpaperPreset {
  id: WallpaperPresetId;
  label: string;
  tag: string;
  source: number;
}

export const CATGIRL_WALLPAPER_PRESETS: CatgirlWallpaperPreset[] = [
  {
    id: 'catgirl-street',
    label: '潮牌街头',
    tag: '默认',
    source: require('../../assets/images/catgirl-bg.jpg'),
  },
  {
    id: 'catgirl-cyber',
    label: '赛博霓虹',
    tag: '酷飒',
    source: require('../../assets/images/catgirl-cyber.jpg'),
  },
  {
    id: 'catgirl-campus',
    label: '学院秋日',
    tag: '暖光',
    source: require('../../assets/images/catgirl-campus.jpg'),
  },
  {
    id: 'catgirl-cozy',
    label: '星空慵懒',
    tag: '治愈',
    source: require('../../assets/images/catgirl-cozy.jpg'),
  },
];

export const CATGIRL_WALLPAPER_MAP: Record<string, number> = Object.fromEntries(
  CATGIRL_WALLPAPER_PRESETS.map((p) => [p.id, p.source])
);
