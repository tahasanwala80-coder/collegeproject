import { useEffect, useRef } from 'react';
import L from 'leaflet';

export function RouteMap({ stops = [], live = null, focusStop = null }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      zoomControl: true,
      attributionControl: true,
    }).setView([23.24, 77.44], 12);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    mapRef.current = map;
    layerGroupRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const validStops = stops.filter((s) => s.lat != null && s.lng != null);
    if (validStops.length === 0) return;

    const coords = validStops.map((s) => [s.lat, s.lng]);

    // Route polyline
    const polyline = L.polyline(coords, {
      color: '#0F2A56',
      weight: 5,
      opacity: 0.8,
    }).addTo(group);

    // Stop markers
    validStops.forEach((s, idx) => {
      const isLast = idx === validStops.length - 1;
      const color = isLast
        ? '#B91C1C'
        : s.is_next
        ? '#D97706'
        : s.passed
        ? '#94A3B8'
        : '#0F2A56';

      const marker = L.circleMarker([s.lat, s.lng], {
        radius: isLast || s.is_next ? 8 : 6,
        color: '#FFFFFF',
        weight: 2,
        fillColor: color,
        fillOpacity: 1,
      }).addTo(group);

      marker.bindPopup(
        `<div style="font-family: sans-serif; min-width: 130px;">
          <strong>${s.sequence}. ${s.name}</strong><br/>
          Scheduled: ${s.scheduled_time}<br/>
          ${s.revised_time !== s.scheduled_time ? `Revised ETA: <b>${s.revised_time}</b>` : ''}
        </div>`
      );
    });

    // Live bus marker
    if (live?.has_live_data && live.snapped_lat != null && live.snapped_lng != null) {
      const busIcon = L.divIcon({
        className: '',
        html: `<div class="bus-marker-pulse" style="
          width: 30px; height: 30px; border-radius: 9999px;
          background: #B91C1C; border: 3px solid #FFFFFF;
          display: flex; align-items: center; justify-content: center;
          color: #FFFFFF; font-weight: 800; font-size: 12px;
          box-shadow: 0 3px 10px rgba(0,0,0,0.35);
        ">🚌</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });

      const busMarker = L.marker([live.snapped_lat, live.snapped_lng], {
        icon: busIcon,
        zIndexOffset: 1000,
      }).addTo(group);

      busMarker.bindPopup(
        `<div><b>Live Bus Position</b><br/>${live.status_label}<br/>${live.contributors} rider(s) sharing</div>`
      );
    }

    if (!focusStop) {
      map.fitBounds(polyline.getBounds(), { padding: [28, 28] });
    }
  }, [stops, live]);

  useEffect(() => {
    if (focusStop?.lat != null && focusStop?.lng != null && mapRef.current) {
      mapRef.current.setView([focusStop.lat, focusStop.lng], 15, { animate: true });
    }
  }, [focusStop]);

  return (
    <div className="relative w-full h-64 sm:h-72 rounded-2xl overflow-hidden border border-slate-200 shadow-sm bg-slate-100">
      <div ref={containerRef} className="w-full h-full z-0" />
      <div className="absolute bottom-2 left-2 z-[400] bg-white/90 backdrop-blur px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-700 shadow border border-slate-200 flex items-center gap-2.5">
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#0F2A56]" /> Upcoming
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Next
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#B91C1C]" /> College
        </span>
      </div>
    </div>
  );
}
