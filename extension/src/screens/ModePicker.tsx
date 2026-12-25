import { Blocks, Briefcase, Code, Film, Image, Trophy, type LucideIcon } from 'lucide-react';
import { Mode } from '../api/schemas';
import { useApp } from '../app/useApp';
import { Row } from '../components/Row';
import { Sheet } from '../components/Sheet';
import { en } from '../strings/en';

const ICONS: Record<Mode, LucideIcon> = {
  coding_agent: Code,
  image_generation: Image,
  video_generation: Film,
  freelancer_brief: Briefcase,
  hackathon_pitch: Trophy,
  no_code: Blocks,
};

export function ModePicker({ mode, onClose }: { mode: Mode; onClose(): void }) {
  const { panel } = useApp();
  return (
    <Sheet title={en.modes.title} onClose={onClose}>
      {Mode.options.map((m) => {
        const Icon = ICONS[m];
        const pick = () => {
          panel.send({ type: 'mode', mode: m });
          onClose();
        };
        return <Row key={m} title={en.modes.names[m]} detail={en.modes.details[m]} icon={<Icon size={20} />} chosen={m === mode} onClick={pick} />;
      })}
    </Sheet>
  );
}
