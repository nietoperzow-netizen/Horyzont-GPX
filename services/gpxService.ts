import { Waypoint } from "../types";

export const parseGpx = (gpxContent: string): Waypoint[] => {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(gpxContent, "text/xml");
  
  const trkpts = xmlDoc.getElementsByTagName("trkpt");
  const waypoints: Waypoint[] = [];

  for (let i = 0; i < trkpts.length; i++) {
    const pt = trkpts[i];
    const lat = parseFloat(pt.getAttribute("lat") || "0");
    const lon = parseFloat(pt.getAttribute("lon") || "0");
    const eleNode = pt.getElementsByTagName("ele")[0];
    const ele = eleNode ? parseFloat(eleNode.textContent || "0") : 0;
    
    // Optional time parsing, though the simulator dictates the interval
    const timeNode = pt.getElementsByTagName("time")[0];
    const time = timeNode ? timeNode.textContent || undefined : undefined;

    if (!isNaN(lat) && !isNaN(lon)) {
      waypoints.push({ lat, lon, ele, time });
    }
  }

  return waypoints;
};