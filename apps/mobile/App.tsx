import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, FlatList, Linking, Pressable, RefreshControl, StyleSheet,
  Text, View, useWindowDimensions,
} from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import {
  apiGet, ApiError, Earthquake, NaturalEvent, NewsItem,
  SourceEnvelope, KnowledgeGraphResponse,
} from "./src/api";

const C = {
  bg: "#06101D", panel: "#0C1B2B", panel2: "#10243A", line: "#1E3B52",
  text: "#EAF4FC", muted: "#91A8BC", cyan: "#5BE2F2", green: "#72E0B2",
  amber: "#F1C477", red: "#FF818A",
};
const Tab = createBottomTabNavigator();

async function openSource(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return;
    await Linking.openURL(parsed.toString());
  } catch {
    // Invalid or unavailable source links are intentionally not opened.
  }
}

function useLiveResource<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);

  const load = useCallback(async (manual = false) => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    if (manual) setRefreshing(true); else setLoading(true);
    setError("");
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15000);
    try {
      const next = await apiGet<T>(path, controller.signal);
      if (activeRequest.current === controller && !controller.signal.aborted) setData(next);
    } catch (e) {
      if (activeRequest.current === controller && (timedOut || !controller.signal.aborted)) {
        setError(timedOut ? "ATLAS request timed out after 15 seconds." : e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Unable to reach ATLAS.");
      }
    } finally {
      clearTimeout(timeout);
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [path]);

  useEffect(() => {
    void load();
    return () => {
      activeRequest.current?.abort();
      activeRequest.current = null;
    };
  }, [load]);
  return { data, error, loading, refreshing, refresh: () => load(true) };
}

function Screen({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.screen, { paddingTop: Math.max(insets.top, 12) }]}>{children}</View>;
}

function Header({ eyebrow, title, subtitle }: { eyebrow: string; title: string; subtitle: string }) {
  return <View style={styles.header}>
    <Text style={styles.eyebrow}>{eyebrow}</Text>
    <Text style={styles.title}>{title}</Text>
    <Text style={styles.subtitle}>{subtitle}</Text>
  </View>;
}

function Panel({ children }: { children: React.ReactNode }) {
  return <View style={styles.panel}>{children}</View>;
}

function EmptyState({ title, detail, loading, error, retry }: {
  title: string; detail: string; loading: boolean; error: string; retry: () => void;
}) {
  if (loading) return <View style={styles.state}><ActivityIndicator color={C.cyan} /><Text style={styles.muted}>Connecting to live sources…</Text></View>;
  if (error) return <View style={styles.state}>
    <Text style={styles.errorTitle}>SOURCE UNAVAILABLE</Text><Text style={styles.muted}>{error}</Text>
    <Pressable onPress={retry} style={styles.retry}><Text style={styles.retryText}>Retry connection</Text></Pressable>
  </View>;
  return <View style={styles.state}><Text style={styles.cardTitle}>{title}</Text><Text style={styles.muted}>{detail}</Text></View>;
}

function OverviewScreen() {
  const health = useLiveResource<{ status: string; service: string; checkedAt: string }>("/api/system/health");
  const quakes = useLiveResource<SourceEnvelope<Earthquake>>("/api/intelligence/earthquakes");
  const events = useLiveResource<SourceEnvelope<NaturalEvent>>("/api/intelligence/natural-events");
  const connected = [health.data?.status === "operational", Boolean(quakes.data), Boolean(events.data)].filter(Boolean).length;

  return <Screen><FlatList
    data={[{ key: "overview" }]}
    keyExtractor={x => x.key}
    contentContainerStyle={styles.content}
    refreshControl={<RefreshControl refreshing={health.refreshing || quakes.refreshing || events.refreshing} onRefresh={() => { void health.refresh(); void quakes.refresh(); void events.refresh(); }} tintColor={C.cyan} />}
    renderItem={() => <>
      <Header eyebrow="GLOBAL INTELLIGENCE / COMMAND" title="ATLAS" subtitle="Observe the world through attributable, live public evidence." />
      <Panel>
        <View style={styles.statusRow}><View style={[styles.statusDot, { backgroundColor: connected === 3 ? C.green : C.amber }]} /><Text style={styles.cardTitle}>SYSTEM CONNECTION</Text><Text style={styles.statusValue}>{connected}/3</Text></View>
        <Text style={styles.muted}>{health.data?.status === "operational" ? "API responding" : health.error || "Checking API health"} · {quakes.data?.provider || "USGS feed pending"} · {events.data?.source ? "NASA EONET responding" : "NASA feed pending"}</Text>
      </Panel>
      <View style={styles.metricGrid}>
        <View style={styles.metric}><Text style={styles.metricValue}>{quakes.data?.items?.length ?? "—"}</Text><Text style={styles.metricLabel}>EARTHQUAKE RECORDS</Text></View>
        <View style={styles.metric}><Text style={styles.metricValue}>{events.data?.items?.length ?? "—"}</Text><Text style={styles.metricLabel}>OPEN EARTH EVENTS</Text></View>
      </View>
      <Panel><Text style={styles.cardTitle}>EVIDENCE FIRST</Text><Text style={styles.body}>ATLAS separates provider observations from analysis. A missing feed is shown as unavailable, never replaced with invented sample data.</Text></Panel>
      <Panel><Text style={styles.cardTitle}>SOURCE FRESHNESS</Text>
        <SourceLine name="USGS earthquakes" fetchedAt={quakes.data?.fetchedAt} error={quakes.error} />
        <SourceLine name="NASA EONET" fetchedAt={events.data?.fetchedAt} error={events.error} />
        <SourceLine name="ATLAS API" fetchedAt={health.data?.checkedAt} error={health.error} />
      </Panel>
      <Text style={styles.footnote}>Informational research interface. Not an emergency alert system or a substitute for official instructions.</Text>
    </>}
  /></Screen>;
}

function SourceLine({ name, fetchedAt, error }: { name: string; fetchedAt?: string; error: string }) {
  return <View style={styles.sourceLine}><View style={{ flex: 1 }}><Text style={styles.body}>{name}</Text><Text style={styles.muted}>{error || (fetchedAt ? new Date(fetchedAt).toLocaleString() : "Waiting for provider")}</Text></View><Text style={{ color: error ? C.red : fetchedAt ? C.green : C.amber }}>{error ? "OFFLINE" : fetchedAt ? "LIVE" : "PENDING"}</Text></View>;
}

function EarthScreen() {
  const r = useLiveResource<SourceEnvelope<Earthquake>>("/api/intelligence/earthquakes");
  return <Screen><Header eyebrow="EARTH OBSERVATORY / USGS" title="Seismic activity" subtitle="Recent earthquake records from the USGS public feed." />
    {r.error || r.loading || !r.data ? <EmptyState title="No records returned" detail="The provider returned no displayable records." loading={r.loading} error={r.error} retry={r.refresh} /> :
    <FlatList data={r.data.items ?? []} keyExtractor={x => x.id} contentContainerStyle={styles.listContent}
      refreshControl={<RefreshControl refreshing={r.refreshing} onRefresh={r.refresh} tintColor={C.cyan} />}
      ListHeaderComponent={<Text style={styles.muted}>SOURCE: {r.data.provider || r.data.source} · FETCHED: {r.data.fetchedAt ? new Date(r.data.fetchedAt).toLocaleTimeString() : "unknown"}</Text>}
      renderItem={({ item }) => <Pressable onPress={() => item.url ? void openSource(item.url) : undefined} accessibilityRole={item.url ? "link" : "text"} accessibilityLabel={`Open USGS record: ${item.title}`}><Panel><View style={styles.itemTop}><Text style={styles.cardTitle}>M {item.magnitude ?? "—"}</Text><Text style={styles.muted}>{item.time ? new Date(item.time).toLocaleString() : "Time unavailable"}</Text></View><Text style={styles.bodyStrong}>{item.place || item.title}</Text><Text style={styles.muted}>{item.title} · Open source record ↗</Text></Panel></Pressable>} />}
  </Screen>;
}

function NewsScreen() {
  const r = useLiveResource<SourceEnvelope<NewsItem>>("/api/intelligence/news?q=world");
  return <Screen><Header eyebrow="GLOBAL INTELLIGENCE / NEWS" title="World briefing" subtitle="Headlines retrieved from attributed public news providers." />
    {r.error || r.loading || !r.data ? <EmptyState title="No headlines available" detail="ATLAS does not create placeholder headlines." loading={r.loading} error={r.error} retry={r.refresh} /> :
    <FlatList data={r.data.items ?? []} keyExtractor={(x, i) => x.url || String(i)} contentContainerStyle={styles.listContent}
      refreshControl={<RefreshControl refreshing={r.refreshing} onRefresh={r.refresh} tintColor={C.cyan} />}
      ListHeaderComponent={<Text style={styles.muted}>PROVIDER: {r.data.provider || r.data.source} · {r.data.items?.length ?? 0} records</Text>}
      renderItem={({ item }) => <Pressable onPress={() => void openSource(item.url)} accessibilityRole="link" accessibilityLabel={`Open news source: ${item.title}`}><Panel><Text style={styles.bodyStrong}>{item.title}</Text><Text style={styles.muted}>{item.domain || "Publisher not supplied"} · {item.published || "Publication time unavailable"} · Open source ↗</Text></Panel></Pressable>} />}
  </Screen>;
}

function EventsScreen() {
  const r = useLiveResource<SourceEnvelope<NaturalEvent>>("/api/intelligence/natural-events");
  return <Screen><Header eyebrow="EARTH OBSERVATORY / NASA EONET" title="Natural events" subtitle="Open events published by NASA's Earth Observatory system." />
    {r.error || r.loading || !r.data ? <EmptyState title="No events available" detail="The NASA feed has not returned records." loading={r.loading} error={r.error} retry={r.refresh} /> :
    <FlatList data={r.data.items ?? []} keyExtractor={x => x.id} contentContainerStyle={styles.listContent}
      refreshControl={<RefreshControl refreshing={r.refreshing} onRefresh={r.refresh} tintColor={C.cyan} />}
      renderItem={({ item }) => <Pressable onPress={() => item.sources?.[0]?.url ? void openSource(item.sources[0].url) : undefined} accessibilityRole={item.sources?.[0]?.url ? "link" : "text"}><Panel><Text style={styles.cardTitle}>{item.title}</Text><Text style={styles.muted}>{item.categories?.join(" · ") || "Category not supplied"} · {item.geometry?.[0]?.date || "Date unavailable"}</Text>{item.description ? <Text style={styles.body}>{item.description}</Text> : null}{item.sources?.[0]?.url ? <Text style={styles.muted}>Open NASA source ↗</Text> : null}</Panel></Pressable>} />}
  </Screen>;
}

function KnowledgeScreen() {
  const r = useLiveResource<KnowledgeGraphResponse>("/api/knowledge/graph?limit=60");
  const graph = r.data;
  return <Screen><Header eyebrow="SYSTEMS INTELLIGENCE / KNOWLEDGE" title="Knowledge graph" subtitle="Persisted entities and source-linked relationships from the ATLAS staging database." />
    {r.error || r.loading || !graph ? <EmptyState title="No graph data available" detail="No persisted knowledge records have been returned." loading={r.loading} error={r.error} retry={r.refresh} /> :
      <FlatList data={graph.items ?? []} keyExtractor={item => item.id} contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={r.refreshing} onRefresh={r.refresh} tintColor={C.cyan} />}
        ListHeaderComponent={<Text style={styles.muted}>SOURCE: {graph.source} · {graph.items.length} NODES · {graph.edges.length} RELATIONSHIPS · FETCHED: {new Date(graph.fetchedAt).toLocaleTimeString()}</Text>}
        ListEmptyComponent={<EmptyState title="Knowledge graph is empty" detail="The database returned no persisted nodes. ATLAS will not fill this view with demo records." loading={false} error="" retry={r.refresh} />}
        renderItem={({ item }) => {
          const relationships = graph.edges.filter(edge => edge.fromId === item.id || edge.toId === item.id);
          return <Panel><Text style={styles.cardTitle}>{item.type.toUpperCase()}</Text><Text style={styles.bodyStrong}>{item.label}</Text>
            <Text style={styles.muted}>Observed: {new Date(item.observedAt).toLocaleString()}</Text>
            {relationships.map(edge => <Text key={edge.id} style={styles.body}>{edge.fromId === item.id ? "→" : "←"} {edge.relation} · {edge.fromId === item.id ? edge.toId : edge.fromId}</Text>)}
            {item.sourceUrl ? <Pressable onPress={() => void openSource(item.sourceUrl!)}><Text style={styles.muted}>Open source evidence ↗</Text></Pressable> : <Text style={styles.muted}>Source URL not recorded</Text>}
          </Panel>;
        }} />}
  </Screen>;
}

function AppShell() {
  const { width } = useWindowDimensions();
  return <NavigationContainer>
    <Tab.Navigator screenOptions={({ route }) => ({
      headerShown: false,
      tabBarStyle: { backgroundColor: C.panel, borderTopColor: C.line, height: 62, paddingBottom: 7, paddingTop: 6 },
      tabBarActiveTintColor: C.cyan,
      tabBarInactiveTintColor: C.muted,
      tabBarLabelStyle: { fontSize: 10, fontWeight: "600" },
      tabBarIcon: ({ color, size }) => {
        const names: Record<string, keyof typeof Ionicons.glyphMap> = {
          Overview: "grid-outline", Earth: "globe-outline", News: "newspaper-outline",
          Events: "pulse-outline", Knowledge: "git-network-outline",
        };
        return <Ionicons name={names[route.name] || "ellipse-outline"} size={width >= 700 ? size + 2 : size} color={color} />;
      },
    })}>
      <Tab.Screen name="Overview" component={OverviewScreen} />
      <Tab.Screen name="Earth" component={EarthScreen} />
      <Tab.Screen name="News" component={NewsScreen} />
      <Tab.Screen name="Events" component={EventsScreen} />\n      <Tab.Screen name="Knowledge" component={KnowledgeScreen} />
    </Tab.Navigator>
  </NavigationContainer>;
}

export default function App() {
  return <SafeAreaProvider><StatusBar style="light" /><AppShell /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  content: { padding: 18, paddingBottom: 34, gap: 14 },
  listContent: { paddingHorizontal: 18, paddingBottom: 34, gap: 10 },
  header: { paddingTop: 8, paddingBottom: 10 },
  eyebrow: { color: C.cyan, fontSize: 10, fontWeight: "700", letterSpacing: 2 },
  title: { color: C.text, fontSize: 29, fontWeight: "800", marginTop: 7 },
  subtitle: { color: C.muted, fontSize: 13, lineHeight: 19, marginTop: 5 },
  panel: { backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 15, gap: 8 },
  cardTitle: { color: C.cyan, fontSize: 12, fontWeight: "800", letterSpacing: 1 },
  body: { color: C.text, fontSize: 13, lineHeight: 20 },
  bodyStrong: { color: C.text, fontSize: 15, fontWeight: "700", lineHeight: 21 },
  muted: { color: C.muted, fontSize: 11, lineHeight: 17 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusValue: { marginLeft: "auto", color: C.green, fontWeight: "800" },
  metricGrid: { flexDirection: "row", gap: 10 },
  metric: { flex: 1, backgroundColor: C.panel2, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 16 },
  metricValue: { color: C.cyan, fontSize: 27, fontWeight: "800" },
  metricLabel: { color: C.muted, fontSize: 9, letterSpacing: 1, marginTop: 5 },
  sourceLine: { flexDirection: "row", alignItems: "center", borderTopColor: C.line, borderTopWidth: 1, paddingVertical: 10 },
  footnote: { color: C.muted, fontSize: 10, lineHeight: 16, paddingHorizontal: 3 },
  state: { padding: 24, alignItems: "center", gap: 12 },
  errorTitle: { color: C.red, fontWeight: "800", fontSize: 11, letterSpacing: 1 },
  retry: { borderWidth: 1, borderColor: C.cyan, borderRadius: 9, paddingHorizontal: 15, paddingVertical: 10, marginTop: 4 },
  retryText: { color: C.cyan, fontSize: 12, fontWeight: "700" },
  itemTop: { flexDirection: "row", justifyContent: "space-between", gap: 8, alignItems: "center" },
});
