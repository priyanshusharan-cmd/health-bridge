import { Tabs } from 'expo-router/js-tabs';
import { CalendarDays, ClipboardList, FileText, Home, type LucideIcon } from 'lucide-react-native';
import { useUser } from '@/lib/auth';
import { TabBar } from '@/navigation/TabBar';

const icon = (Icon: LucideIcon) =>
  function TabIcon({ color, size }: { color: Parameters<LucideIcon>[0]['color']; size: number }) {
    return <Icon color={color} size={size} strokeWidth={1.6} />;
  };

export default function TabsLayout() {
  const { role } = useUser();
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon(Home) }} />
      <Tabs.Protected guard={role === 'patient'}>
        <Tabs.Screen name="visits" options={{ title: 'Visits', tabBarIcon: icon(CalendarDays) }} />
        <Tabs.Screen name="records" options={{ title: 'Records', tabBarIcon: icon(FileText) }} />
        <Tabs.Screen name="care-plan" options={{ title: 'Care plan', tabBarIcon: icon(ClipboardList) }} />
      </Tabs.Protected>
    </Tabs>
  );
}
