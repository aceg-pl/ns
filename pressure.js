
(async () => {
    const DEFAULT_LAT = 53.2220301;
    const DEFAULT_LON = 18.0544024;

    // Hidden chart container
    const c = document.createElement("div");
    c.style.cssText =
        "position:fixed;left:-9999px;top:0;width:180px;height:85px";
    document.body.appendChild(c);

    // Location button
    const b = document.createElement("button");
    b.textContent = "📍";
    b.title = "Use current location";
    b.style.cssText =
        "position:fixed;top:8px;right:8px;z-index:999999;" +
        "font:11px Arial;padding:3px 7px;border:1px solid #aaa;" +
        "border-radius:5px;background:white;color:#555";
    document.body.appendChild(b);

    let chart;
    let currentLat = DEFAULT_LAT;
    let currentLon = DEFAULT_LON;

    // Error reporting
    function reportError(message) {
        console.error("Pressure:", message);
        window.pressureError = message;
        b.textContent = "📍";
        b.disabled = false;
        b.title = message;
    }

    // Load uPlot
    function loadLibrary() {
        if (window.uPlot) return Promise.resolve();

        return new Promise((resolve, reject) => {
            const s = document.createElement("script");
            s.src =
                "https://unpkg.com/uplot@1.6.30/dist/uPlot.iife.min.js";
            s.onload = resolve;
            s.onerror = () => reject(
                new Error("Unable to load uPlot library")
            );
            document.head.appendChild(s);
        });
    }

    // Midnight vertical lines
    function dayLines(x) {
        const days = [];

        for (let i = 1; i < x.length; i++) {
            if (new Date(x[i] * 1000).getHours() === 0) {
                days.push(x[i]);
            }
        }

        return {
            hooks: {
                draw: u => {
                    const {
                        top, left, width, height
                    } = u.bbox;

                    const ctx = u.ctx;
                    ctx.save();
                    ctx.strokeStyle = "#555";
                    ctx.lineWidth = 0.8;
                    ctx.setLineDash([2, 2]);

                    for (const ts of days) {
                        const px = u.valToPos(ts, "x", true);

                        if (px < left || px > left + width) continue;

                        ctx.beginPath();
                        ctx.moveTo(px, top);
                        ctx.lineTo(px, top + height);
                        ctx.stroke();
                    }

                    ctx.restore();
                }
            }
        };
    }

    // Horizontal reference lines
    function refLines(values, color = "#d33") {
        return {
            hooks: {
                draw: u => {
                    const {
                        top, left, width, height
                    } = u.bbox;

                    const ctx = u.ctx;
                    ctx.save();
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 1;
                    ctx.setLineDash([4, 3]);

                    for (const value of values) {
                        const py = u.valToPos(value, "p", true);

                        if (py < top || py > top + height) continue;

                        ctx.beginPath();
                        ctx.moveTo(left, py);
                        ctx.lineTo(left + width, py);
                        ctx.stroke();
                    }

                    ctx.restore();
                }
            }
        };
    }

    // Current time vertical line
    function nowLine(timestamp) {
        return {
            hooks: {
                draw: u => {
                    const px = u.valToPos(timestamp, "x", true);

                    const {
                        left, width, top, height
                    } = u.bbox;

                    if (px < left || px > left + width) return;

                    const ctx = u.ctx;
                    ctx.save();
                    ctx.strokeStyle = "#e74c3c";
                    ctx.lineWidth = 1;
                    ctx.setLineDash([3, 3]);

                    ctx.beginPath();
                    ctx.moveTo(px, top);
                    ctx.lineTo(px, top + height);
                    ctx.stroke();

                    ctx.restore();
                }
            }
        };
    }

    // Retrieve weather and render chart
    async function loadWeather(lat, lon) {
        b.disabled = true;
        b.textContent = "…";

        try {
            const q = new URLSearchParams({
                latitude: lat,
                longitude: lon,
                hourly: "pressure_msl,precipitation",
                past_days: "7",
                forecast_days: "7",
                timezone: "auto"
            });

            const response = await fetch(
                "https://api.open-meteo.com/v1/forecast?" + q
            );

            if (!response.ok) {
                throw new Error("Open-Meteo HTTP " + response.status);
            }

            const j = await response.json();

            if (!j.hourly || !j.hourly.time) {
                throw new Error("Missing hourly weather data");
            }

            // uPlot time values must be Unix seconds
            const x = j.hourly.time.map(
                t => new Date(t).getTime() / 1000
            );

            const pressure = j.hourly.pressure_msl.map(
                v => v == null ? null : Number(v)
            );

            const precipitation = j.hourly.precipitation.map(
                v => v == null ? null : Number(v)
            );

            const now = Date.now() / 1000;

            if (chart) {
                chart.destroy();
                chart = null;
            }

            // Build chart
            chart = new uPlot({
                width: 180,
                height: 85,

                padding: [6, 6, 6, 6],

                scales: {
                    x: { time: 1 },
                    p: { auto: true },
                    r: {
                        range: [
                            0,
                            Math.max(
                                1,
                                ...precipitation.filter(v => v != null)
                            )
                        ]
                    }
                },

                legend: { show: false },

                axes: [
                    {
                        show: true,
                        size: 22,
                        stroke: "#888",
                        font: "7px Arial",
                        gap: 2,
                        ticks: { show: false },
                        grid: { show: false },

                        values: (u, ticks) =>
                            ticks.map(v =>
                                new Date(v * 1000).toLocaleDateString(
                                    "en-US",
                                    {
                                        month: "short",
                                        day: "2-digit"
                                    }
                                )
                            )
                    },
                    {
                        show: true,
                        scale: "p",
                        size: 25,
                        stroke: "#888",
                        font: "7px Arial",
                        gap: 2,
                        ticks: { show: false },
                        grid: { show: false },

                        values: (u, ticks) =>
                            ticks.map(Math.round),

                        splits: u => {
                            const s = u.scales.p;
                            const min = Math.ceil(s.min / 2) * 2;
                            const max = Math.floor(s.max / 2) * 2;

                            const result = [];

                            for (let v = min; v <= max; v += 2) {
                                result.push(v);
                            }

                            return result;
                        }
                    }
                ],

                series: [
                    {},
                    {
                        scale: "p",
                        stroke: "#ff8800",
                        width: 1,
                        points: { show: false }
                    },
                    {
                        scale: "r",
                        stroke: "#2b6cb0",
                        width: 1,
                        points: { show: false }
                    }
                ],

                plugins: [
                    nowLine(now),
                    refLines([1000, 1026]),
                    refLines([1013], "#008000"),
                    dayLines(x)
                ]

            }, [x, pressure, precipitation], c);

            // Export rendered PNG
            await new Promise(resolve =>
                setTimeout(resolve, 300)
            );

            const canvas = c.querySelector("canvas");

            if (!canvas) {
                throw new Error("Chart canvas was not created");
            }

            window.pressurePNG = canvas.toDataURL("image/png");
            window.pressureError = null;

            currentLat = lat;
            currentLon = lon;

            b.textContent = "📍";
            b.title = `Location: ${lat.toFixed(4)}, ${lon.toFixed(4)}`;

            console.log(
                "Pressure chart ready:",
                lat,
                lon,
                x.length,
                "hourly records"
            );

        } catch (e) {
            reportError(e.message);
        } finally {
            b.disabled = false;
        }
    }

    // Request current location
    b.onclick = () => {
        if (!navigator.geolocation) {
            alert("Geolocation is not supported by this browser.");
            return;
        }

        b.disabled = true;
        b.textContent = "…";

        navigator.geolocation.getCurrentPosition(
            position => {
                loadWeather(
                    position.coords.latitude,
                    position.coords.longitude
                );
            },

            error => {
                const messages = {
                    1: "Permission denied. Check Safari location permissions.",
                    2: "Position unavailable. Check device Location Services.",
                    3: "Location request timed out. Try again."
                };

                b.disabled = false;
                b.textContent = "📍";

                const message =
                    messages[error.code] || error.message;

                b.title = message;

                console.warn("Geolocation:", error.code, error.message);

                alert(
                    message +
                    "\n\nKeeping original coordinates: " +
                    DEFAULT_LAT + ", " + DEFAULT_LON
                );
            },

            {
                enableHighAccuracy: false,
                timeout: 20000,
                maximumAge: 300000
            }
        );
    };

    // Initial chart: always use hardcoded coordinates
    try {
        await loadLibrary();
        await loadWeather(DEFAULT_LAT, DEFAULT_LON);
    } catch (e) {
        reportError(e.message);
    }

})();
