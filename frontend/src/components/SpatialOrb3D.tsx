import React from 'react';

interface SpatialOrb3DProps {
  size?: number;
  active?: boolean;
}

export const SpatialOrb3D: React.FC<SpatialOrb3DProps> = ({ size = 78, active = false }) => {
  return (
    <div
      className={`orb-3d-scene ${active ? 'active' : ''}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <div className="orb-3d-stage">
        <div className="orb-ring orb-ring-1" />
        <div className="orb-ring orb-ring-2" />
        <div className="orb-ring orb-ring-3" />
        <div className="orb-core" />
      </div>
    </div>
  );
};
