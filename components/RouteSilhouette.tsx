import React, { useMemo } from 'react';
import { Waypoint } from '../types';
import { buildSvgSilhouette } from '../services/gpxService';

interface RouteSilhouetteProps {
  waypoints: Waypoint[];
  accentColor?: string;
  className?: string;
}

const RouteSilhouette: React.FC<RouteSilhouetteProps> = ({
  waypoints,
  accentColor = '#171717',
  className = ''
}) => {
  const { pathD, startPoint, endPoint } = useMemo(
    () => buildSvgSilhouette(waypoints, 240, 100, 14),
    [waypoints]
  );

  return (
    <svg
      viewBox="0 0 240 100"
      className={`w-full h-24 block select-none ${className}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {pathD ? (
        <>
          <path
            d={pathD}
            fill="none"
            stroke={accentColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {endPoint && (
            <circle
              cx={endPoint.x}
              cy={endPoint.y}
              r="3.2"
              fill="#ffffff"
              stroke="#171717"
              strokeWidth="1.8"
            />
          )}
          {startPoint && (
            <circle
              cx={startPoint.x}
              cy={startPoint.y}
              r="3.8"
              fill="#10b981"
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          )}
        </>
      ) : (
        <line
          x1="40"
          y1="50"
          x2="200"
          y2="50"
          stroke="#e4e4e7"
          strokeWidth="2"
          strokeDasharray="4 4"
        />
      )}
    </svg>
  );
};

export default RouteSilhouette;
