import { Tabs } from 'expo-router/js-tabs';
import { CalendarDays, ClipboardList, FileText, Home, MessageSquare, type LucideIcon } from 'lucide-react-native';
import { useUser } from '@/lib/auth';
import { useInbox } from '@/lib/queries';
import { TabBar } from '@/navigation/TabBar';

const icon = (Icon: LucideIcon) =>
  function TabIcon({ color, size }: { color: Parameters<LucideIcon>[0]['color']; size: number }) {
    return <Icon color={color} size={size} strokeWidth={1.6} />;
  };

export default function TabsLayout() {
  const { role } = useUser();
  const waiting = (useInbox().data ?? []).filter((c) => c.awaiting === role || c.unread > 0).length;
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon(Home) }} />
      <Tabs.Protected guard={role === 'patient'}>
        <Tabs.Screen name="visits" options={{ title: 'Visits', tabBarIcon: icon(CalendarDays) }} />
        <Tabs.Screen name="records" options={{ title: 'Records', tabBarIcon: icon(FileText) }} />
        <Tabs.Screen name="care-plan" options={{ title: 'Care plan', tabBarIcon: icon(ClipboardList) }} />
      </Tabs.Protected>
      <Tabs.Screen
        name="messages"
        options={{ title: 'Messages', tabBarIcon: icon(MessageSquare), tabBarBadge: waiting || undefined }}
      />
    </Tabs>
  );
}
