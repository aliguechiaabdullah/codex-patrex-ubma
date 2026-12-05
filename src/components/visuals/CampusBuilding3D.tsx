"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import type { ScopedExplorerRoom } from "./CampusBuildingExplorer";

function pickRoomHex(rm: ScopedExplorerRoom, colorBy: "status" | "department" | "type"): number {
  if (colorBy === "status") {
    if (rm.status === "MAINTENANCE" || rm.slotStatus === "MAINTENANCE") return 0xd97706;
    if (rm.slotStatus === "BOOKED") return 0xb91c1c;
    if (rm.status === "INACTIVE") return 0x64748b;
    return 0x047857;
  }
  if (colorBy === "type") {
    const palette: Record<string, number> = {
      AMPHITHEATER: 0xb91c1c,
      TD_TP: 0x047857,
      TEACHING_LAB: 0x0284c7,
      MEETING_ROOM: 0x7c3aed,
      VIDEOCONFERENCE: 0x0d9488,
      SPORTS_SPACE: 0xca8a04,
    };
    return palette[rm.type] ?? 0x475569;
  }
  const seed = (rm.departmentCode || "POOL").split("").reduce((s, c) => s + c.charCodeAt(0), 0);
  const deptColors = [0x047857, 0x0284c7, 0xb91c1c, 0x0f766e, 0x4338ca, 0xb45309];
  return deptColors[seed % deptColors.length];
}

export default function CampusBuilding3D({
  rooms,
  colorBy,
  selectedId,
  onSelect,
}: {
  rooms: ScopedExplorerRoom[];
  colorBy: "status" | "department" | "type";
  selectedId: string | null;
  onSelect: (room: ScopedExplorerRoom) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState<ScopedExplorerRoom | null>(null);
  const camControlRef = useRef<{ theta: number; phi: number; radius: number }>({
    theta: 0.72,
    phi: 0.92,
    radius: 17,
  });

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const width = container.clientWidth || 640;
    const height = 340;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf8fafc);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 200);
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xffffff, 0.85);
    scene.add(ambient);
    const sun = new THREE.DirectionalLight(0xffffff, 0.7);
    sun.position.set(12, 20, 14);
    scene.add(sun);

    const grid = new THREE.GridHelper(36, 24, 0xcbd5e1, 0xe2e8f0);
    scene.add(grid);

    // Group rooms by building -> schematic architectural stacks
    const byBld = new Map<string, ScopedExplorerRoom[]>();
    for (const r of rooms.slice(0, 60)) {
      const list = byBld.get(r.buildingCode) || [];
      list.push(r);
      byBld.set(r.buildingCode, list);
    }

    const pickables: Array<{ mesh: THREE.Mesh; room: ScopedExplorerRoom }> = [];
    const entries = Array.from(byBld.entries());
    const cols = Math.max(1, Math.ceil(Math.sqrt(entries.length)));

    entries.forEach(([, bRooms], bIdx) => {
      const bx = ((bIdx % cols) - (cols - 1) / 2) * 7.2;
      const bz = (Math.floor(bIdx / cols) - (Math.ceil(entries.length / cols) - 1) / 2) * 7.2;

      const baseMesh = new THREE.Mesh(
        new THREE.BoxGeometry(5.6, 0.18, 5.6),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0 })
      );
      baseMesh.position.set(bx, 0.09, bz);
      scene.add(baseMesh);

      const floorBuckets = new Map<number, ScopedExplorerRoom[]>();
      for (const rm of bRooms) {
        const fl = rm.floorLevel ?? 0;
        const arr = floorBuckets.get(fl) || [];
        arr.push(rm);
        floorBuckets.set(fl, arr);
      }

      const sortedFloors = Array.from(floorBuckets.entries()).sort(([a], [b]) => a - b);
      sortedFloors.forEach(([, flRooms], flIdx) => {
        const y = 0.72 + flIdx * 1.15;
        flRooms.slice(0, 9).forEach((rm, rIdx) => {
          const rx = bx + ((rIdx % 3) - 1) * 1.55;
          const rz = bz + (Math.floor(rIdx / 3) - 1) * 1.55;
          const isSel = rm.id === selectedId;
          const geom = new THREE.BoxGeometry(1.28, 0.86, 1.28);
          const mat = new THREE.MeshStandardMaterial({
            color: pickRoomHex(rm, colorBy),
            emissive: isSel ? 0x111827 : 0x000000,
            roughness: 0.45,
          });
          const mesh = new THREE.Mesh(geom, mat);
          mesh.position.set(rx, y, rz);
          scene.add(mesh);
          pickables.push({ mesh, room: rm });
        });
      });
    });

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;
    let rafId = 0;

    const updateCamera = () => {
      const { theta, phi, radius } = camControlRef.current;
      camera.position.x = radius * Math.sin(phi) * Math.cos(theta);
      camera.position.y = Math.max(2.2, radius * Math.cos(phi));
      camera.position.z = radius * Math.sin(phi) * Math.sin(theta);
      camera.lookAt(0, 1.5, 0);
      renderer.render(scene, camera);
    };
    updateCamera();

    const onDown = (e: PointerEvent) => {
      dragging = true;
      moved = false;
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
        camControlRef.current.theta -= dx * 0.008;
        camControlRef.current.phi = Math.min(1.42, Math.max(0.35, camControlRef.current.phi - dy * 0.007));
        lastX = e.clientX;
        lastY = e.clientY;
        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(updateCamera);
      } else {
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(pickables.map((p) => p.mesh));
        if (hits.length > 0) {
          const hit = pickables.find((p) => p.mesh === hits[0].object);
          setHovered(hit?.room ?? null);
          renderer.domElement.style.cursor = "pointer";
        } else {
          setHovered(null);
          renderer.domElement.style.cursor = "grab";
        }
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (!moved) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(pickables.map((p) => p.mesh));
        if (hits.length > 0) {
          const hit = pickables.find((p) => p.mesh === hits[0].object);
          if (hit) onSelect(hit.room);
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camControlRef.current.radius = Math.min(32, Math.max(8, camControlRef.current.radius + e.deltaY * 0.015));
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(updateCamera);
    };

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 640;
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
      updateCamera();
    };

    const dom = renderer.domElement;
    dom.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    dom.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(rafId);
      dom.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      dom.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", onResize);
      pickables.forEach((p) => {
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
      });
      renderer.dispose();
    };
  }, [colorBy, onSelect, rooms, selectedId]);

  const adjustZoom = (delta: number) => {
    camControlRef.current.radius = Math.min(32, Math.max(8, camControlRef.current.radius + delta));
    setHovered((h) => (h ? { ...h } : null));
  };

  return (
    <div className="relative rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
      <div ref={hostRef} className="w-full h-[340px]" role="region" aria-label="Schematic 3D Building Explorer" />
      <div className="absolute top-2.5 end-2.5 flex items-center gap-1">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => adjustZoom(-3)}
          className="rounded-lg bg-white/95 border border-slate-200 p-1.5 shadow-xs hover:bg-slate-50"
        >
          <ZoomIn className="w-3.5 h-3.5 text-slate-700" />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => adjustZoom(3)}
          className="rounded-lg bg-white/95 border border-slate-200 p-1.5 shadow-xs hover:bg-slate-50"
        >
          <ZoomOut className="w-3.5 h-3.5 text-slate-700" />
        </button>
        <button
          type="button"
          aria-label="Reset camera"
          onClick={() => {
            camControlRef.current = { theta: 0.72, phi: 0.92, radius: 17 };
            setHovered(null);
          }}
          className="rounded-lg bg-white/95 border border-slate-200 p-1.5 shadow-xs hover:bg-slate-50"
        >
          <RotateCcw className="w-3.5 h-3.5 text-slate-700" />
        </button>
      </div>
      {hovered && (
        <div className="pointer-events-none absolute bottom-2.5 start-2.5 rounded-lg bg-slate-900/90 text-white px-2.5 py-1.5 text-[11px] shadow">
          <span className="font-bold ltr-code">{hovered.code}</span> · {hovered.name} ({hovered.status})
        </div>
      )}
    </div>
  );
}
