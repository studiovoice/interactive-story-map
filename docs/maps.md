# Maps and place search

## Basics

Maps use [MapLibre GL](https://maplibre.org) with [OpenFreeMap](https://openfreemap.org) tiles (the Positron and Dark
styles, following the theme). The components are in [`src/components/map`](../src/components/map):

- `<MapView>`: the map itself. It's a globe that flattens as you zoom in; pass `projection="mercator"` for a map that's
  always flat. 3D buildings rise in from zoom 14; `buildings={false}` turns them off.
- `<PointsLayer>`: many points, drawn on the GPU as one layer. It can merge nearby points into clusters when zoomed out.
  Points at the same spot are drawn as one stack that opens a list.
- `<AreaLayer>`: the circles of approximate and hidden locations. The selected point's circle always shows. The others
  only show if the viewer turns on "Show all approximate areas" in the settings menu.
- `<MapMarker>`: one DOM marker, for a handful of special ones.
- `<MapLayer>`: any other GeoJSON, such as routes.

## How points load

The explore map gets a small `MapPoint` per point (id, title, location, file kinds). Everything else is loaded when a
point is opened (`GET /api/points/:id`). Search runs on the server (`GET /api/points/search`), which returns the matching
ids to filter the map, and the closest few in full.

This is fine up to around 10,000 points and gets slow around 50,000. The first step
then is to load the points from their own cacheable route instead of with the page, and later as vector tiles from PostGIS.

## Where maps open

Viewers choose where the explore and new-point maps open in the settings menu: the default area, where they left off, or
a place they pick. The default area is `NEXT_PUBLIC_DEFAULT_VIEW` (named by `NEXT_PUBLIC_DEFAULT_VIEW_LABEL`), or a fit of
all points if that's not set. The home button goes to the viewer's chosen place, or else the default area. Story maps
follow the story instead. See [`start-view.ts`](../src/components/map/start-view.ts).

Settings are kept in the browser's localStorage. To add one, add it to
[`src/lib/settings.ts`](../src/lib/settings.ts) and give it a row in
[`settings-menu.tsx`](../src/components/settings-menu.tsx).

## Place search

The search boxes also find places (streets, parks, cities) through `GET /api/geocode`, which calls
[`src/lib/geocoding`](../src/lib/geocoding). Results favour the area on screen, and are cached. The same service fills in
each point's neighbourhood and city.

`GEOCODER` picks the service. Both use OpenStreetMap data:

- `photon` (default): the public [Photon](https://photon.komoot.io) server. It needs no key, but is often very slow or
  times out. You can host your own and set `PHOTON_URL`.
- `geoapify`: [Geoapify](https://www.geoapify.com), with `GEOAPIFY_API_KEY`. The free plan has 3,000 requests a day and
  requires attribution, which the search results show.

To use another service, add a case in `src/lib/geocoding/index.ts`. The public Nominatim server isn't an option, because
its policy forbids autocomplete.
