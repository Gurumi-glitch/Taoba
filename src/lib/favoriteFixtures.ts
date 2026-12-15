import type { RouteFavorite, StationFavorite } from "./bindings/ipc";

export const T105_AT_13209: StationFavorite = {
  station: "13209",
  stationName: "復興中正路口(桃園火車站)",
  at: { lat: 24.990577, lon: 121.313636 },
  routeGroup: "LHY10501",
  routeNo: "T105",
  directions: [
    {
      routeId: "LHY10501",
      stopId: "13209",
      letter: null,
      destination: "桃園區公所",
    },
  ],
};

export const T105_ROUTE_FAVORITE: RouteFavorite = {
  routeGroup: "LHY10501",
  routeId: "LHY10501",
  routeNo: "T105",
  destinations: ["桃園區公所"],
};
