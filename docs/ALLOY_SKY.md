# The sky: sun, moon, stars and pollution

What lights a place, by day and by night, and how much of it dirty air and city light take or add. The model is [`packages/sky`](../packages/sky/README.md), with no screen code, so Alloy Plan can use it too. Alloy Build shows it on its **Sky** page.

Started on 25 Dec 2026 from Madhav's request: not only the sun, but moonlight and starlight, and pollution to account for how much of them arrives.

## What is modelled

| Light | Model | Checked against |
| --- | --- | --- |
| Where the moon is, its phase and distance | Meeus, *Astronomical Algorithms*, chapter 47, seen from the place and not from the middle of the Earth | His worked example (0.0001°). One JPL Horizons position (0.002°). Rise, set, height and phase on six days over Hyderabad from timeanddate.com (1.6 minutes, 0.25°) |
| Eclipses of the moon | The Earth's shadow, Meeus chapter 54 | The total eclipse of 3 Mar 2026, NASA's times |
| How bright the moon is | ROLO, Kieffer and Stone (2005), fitted to years of measurements by the USGS | A full moon measured at 0.26 lx (Kyba, Mohar and Posch 2017), and Seidelmann's table (1992) for a full and a half moon |
| Air and haze, for the sun and the moon alike | Clean air, ozone, and haze as an optical depth. Two-stream (delta-Eddington) for the total, single scattering for where in the sky it lies | The IES clear sky (straight light within 5 %, sky within 15 %) and Seidelmann's daylight table (20 %) |
| The moonlit sky | The same air | Krisciunas and Schaefer (1991), table 2 (20 %) |
| Dusk | Seidelmann (1992), dimmed by haze | It is that table |
| Stars | 5,044 stars to magnitude 6 one by one. Fainter ones and the Milky Way after Roach and Gordon, in Benn and Ellison (1998) | The whole dark sky against the 21.9 mag/arcsec² of La Palma and Seidelmann's 0.65 mlx |
| The glow of the upper air, and sunlight on dust between the planets | Leinert and others (1998), table 16, and an airglow of 145 S10 | As above |
| City light on the sky | Garstang (1986), through the same haze. Set by a reading overhead, or by a city's people, distance and direction | Garstang's own Denver. Skies measured over Balaguer, Spain (Jechow and others 2017): overhead within 30 %, on the ground within 65 %. Berlin (Jechow, Kyba and Hölker 2022), though the lamp value was chosen to fit Berlin, so that is not an independent check |
| How many stars one can see | Schaefer (1990) | The formula only |

**Haze works both ways.** It dims the moon and the stars and spreads their light over the sky, so shadows fade. Over a city it makes the sky brighter. Outside one it hides the city's glow.

**What has only been checked against theory or against other models:** the light on a window, the number of stars, any haze above 0.5 together with city light, and all of it over Hyderabad. No light meter has been held against Build.

## In Build

- **Sky** page: the moon and its phase, the next full moon, the next dark night, and a night to play through
- Lux on open ground by source, through the night and at the moment shown
- Moonlight with its shadows in the 3D view, the stars, and a map of the whole sky
- Light on the outside of each pane, and its hours of moonlight that night
- Haze as a name, an optical depth or how far one can see. City light as a name, a sky meter reading, or a city nearby
- **Lifted to read** or **As dark as it feels**. Lifted keeps the true balance of moonlight and skylight in the shadows. The numbers are never lifted

A site starts with a haze of 0.45 and an overhead sky of 18.5. The haze is between the two seasons measured over Hyderabad at 500 nm, 0.46 after the monsoon and 0.65 before it (Kaskaoutis and others 2009). The 18.5 is a middle value for a city. No published reading for Hyderabad was found, so it should be replaced by one.

## Not modelled

Clouds, trees, hills, planets, lamps on the plot or in the street, colour of the city's lamps, light into rooms, and the ground's own shade. Lux is the eye's daytime measure. At night the eye is relatively better at blue, so moonlight looks a little stronger than its lux.

## What could come next, for Madhav to choose

| Step | What it adds | Why |
| --- | --- | --- |
| Clouds | Cover from clear to overcast, day and night | The largest thing missing. Over Berlin, clouds made the light on the ground 5 to 12 times stronger in the city, and left it about the same 28 km out (Jechow and others 2022) |
| The project's own lamps | Outdoor lamps with an output and a shield: light on the plot, spill over the plot line, and what they add to the sky | It turns the night study into a design tool: how to light a path and keep the stars |
| Trees and hills | Shade from trees by season and from the skyline | They matter as much as neighbours for low sun and moon |
| Light into rooms | How far daylight and moonlight reach inside | Stage B4 has daylight. The same sky can feed it |
| Haze from today's air | Haze from an air quality reading, or by month for a city | People know their AQI, not an optical depth. The link between the two is loose and needs care |
| City glow in Plan | The same glow over a whole city, with lamp types and shields as a planning choice | The model takes lumens per person and the share sent upwards already |

Neighbours come with Build's ground (pull request 98): once it is merged they shade the moon and the sky as they shade the sun.
