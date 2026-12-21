import { Tabs } from 'expo-router/js-tabs';
import {
  CalendarDays,
  ClipboardList,
  FileText,
  Home,
  ListTodo,
  MessageSquare,
  Users,
  type LucideIcon,
} from 'lucide-react-native';
import { useUser } from '@/lib/auth';
import { useInbox } from '@/lib/queries';
import { TabBar } from '@/navigation/TabBar';

const icon = (Icon: LucideIcon) =>
  function TabIcon({ color, size }: { color: Parameters<LucideIcon>[0]['color']; size: number }) {
    return <Icon color={color} size={size} strokeWidth={1.6} />;
  };

export default function TabsLayout() {
  const { role } = useUser();
  const patient = role === 'patient';
  const doctor = role === 'clinician';
  const inbox = useInbox('open', patient || doctor);
  const waiting = (inbox.data ?? []).filter((c) => c.awaiting === role || c.unread > 0).length;
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen
        name="index"
        options={patient ? { title: 'Home', tabBarIcon: icon(Home) } : { title: 'Today', tabBarIcon: icon(ListTodo) }}
      />
      <Tabs.Protected guard={patient}>
        <Tabs.Screen name="visits" options={{ title: 'Visits', tabBarIcon: icon(CalendarDays) }} />
        <Tabs.Screen name="records" options={{ title: 'Records', tabBarIcon: icon(FileText) }} />
        <Tabs.Screen name="care-plan" options={{ title: 'Care plan', tabBarIcon: icon(ClipboardList) }} />
      </Tabs.Protected>
      <Tabs.Protected guard={doctor}>
        <Tabs.Screen name="patients" options={{ title: 'Patients', tabBarIcon: icon(Users) }} />
      </Tabs.Protected>
      <Tabs.Protected guard={patient || doctor}>
        <Tabs.Screen
          name="messages"
          options={{ title: 'Messages', tabBarIcon: icon(MessageSquare), tabBarBadge: waiting || undefined }}
        />
      </Tabs.Protected>
      <Tabs.Protected guard={doctor}>
        <Tabs.Screen name="schedule" options={{ title: 'Schedule', tabBarIcon: icon(CalendarDays) }} />
      </Tabs.Protected>
    </Tabs>
  );
}
