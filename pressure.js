
(async () => {
    const DEFAULT_LAT = 53.2220301;
    const DEFAULT_LON = 18.0544024;

    // Hidden chart container
    const c = document.createElement("div");
    c.style.cssText =
        "position:fixed;left:-9999px;top:0;width:180px;height:85px;background:transparent";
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
    let requestId = 0;

    function reportError(e) {
        console.error("Pressure chart:", e);
        window.pressureError = e.message || String(e);
        b.textContent = "📍";
        b.disabled = false;
        b.title = window.pressureError;
    }

    // Load uPlot
    async function loadLibrary() {
        if (window.uPlot) return;

        await new Promise((resolve, reject) => {
            const s = document.createElement("script");
            s.src =
                "https://unpkg.com/uplot@1.6.30/dist/uPlot.iife.min.js";
            s.onload = resolve;
            s.onerror = () =>
                reject(new Error("uPlot failed to load"));
            document.head.appendChild(s);
        });
    }

    // Vertical midnight lines
    function dayLines(x) {
        return {
            hooks: {
                draw: u => {
                    const { top, left, width, height } = u.bbox;
                    const ctx = u.ctx;

                    ctx.save();
                    ctx.strokeStyle = "#555";
                    ctx.lineWidth = 0.8;
                    ctx.setLineDash([2, 2]);

                    for (const ts of x) {
                        if (new Date(ts * 1000).getHours() !== 0)
                            continue;

                        const px = u.valToPos(ts, "x", true);

                        if (px < left || px > left + width)
                            continue;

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

    // Exactly three pressure labels INSIDE the plot
    function pressureLabels() {
        return {
            hooks: {
                draw: u => {
                    const { top, left, height } = u.bbox;
                    const ctx = u.ctx;
                    const s = u.scales.p;

                    const positions = [
                        top + 5,
                        top + height / 2,
                        top + height - 5
                    ];

                    ctx.save();
                    ctx.font = "8px Arial";
                    ctx.textAlign = "left";
                    ctx.textBaseline = "middle";
                    ctx.fillStyle = "#888";

                    positions.forEach(y => {
                        const value = Math.round(
                            u.posToVal(y, "p", true)
                        );

                        ctx.fillText(
                            String(value),
                            left + 2,
                            y
                        );
                    });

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
                    const { top, left, width, height } = u.bbox;
                    const ctx = u.ctx;

                    ctx.save();
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 1;
                    ctx.setLineDash([4, 3]);

                    for (const value of values) {
                        const py = u.valToPos(value, "p", true);

                        if (py < top || py > top + height)
                            continue;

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

    // Current time line
    function nowLine(timestamp) {
        return {
            hooks: {
                draw: u => {
                    const px = u.valToPos(timestamp, "x", true);
                    const { left, width, top, height } = u.bbox;

                    if (px < left || px > left + width)
                        return;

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

    // Publish PNG and refresh displayed image
    function publishPNG(canvas) {
        window.pressurePNG = canvas.toDataURL("image/png");
        window.pressureError = null;

        const img =
            document.getElementById("i") ||
            document.getElementById("pressure");

        if (img) {
            img.src = window.pressurePNG;
        }

        window.dispatchEvent(
            new Event("pressurepngready")
        );

        console.log("pressure.png ready");
    }

    // Fetch weather and render chart
    async function loadWeather(lat, lon) {
        const id = ++requestId;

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
                throw new Error(
                    "Open-Meteo HTTP " + response.status
                );
            }

            const j = await response.json();

            if (!j.hourly || !j.hourly.time) {
                throw new Error("Missing hourly weather data");
            }

            if (id !== requestId) return;

            // uPlot time values: Unix seconds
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

            const rainMax = Math.max(
                1,
                ...precipitation.filter(v => v != null)
            );

            // Daily date ticks, every second day
            const dateTicks = x.filter(
                ts => new Date(ts * 1000).getHours() === 0
            ).filter((ts, i) => i % 2 === 0);

            chart = new uPlot({
                width: 180,
                height: 85,

                background: "transparent",

                // Original padding retained
                padding: [4, 3, 11, 3],

                scales: {
                    x: { time: 1 },
                    p: { auto: true },
                    r: { range: [0, rainMax] }
                },

                legend: { show: false },

                axes: [
                    {
                        show: true,
                        size: 11,
                        stroke: "#888",
                        font: "5px Arial",
                        gap: 1,
                        ticks: { show: false },
                        grid: { show: false },

                        splits: () => dateTicks,

                        values: (u, ticks) =>
                            ticks.map(v => {
                                const d = new Date(v * 1000);

                                return String(d.getDate()).padStart(2, "0") +
                                    "." +
                                    String(d.getMonth() + 1).padStart(2, "0");
                            })
                    },
                    {
                        show: false,
                        scale: "p"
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
                    dayLines(x),
                    pressureLabels()
                ]

            }, [x, pressure, precipitation], c);

            // Wait for chart rendering
            await new Promise(resolve =>
                requestAnimationFrame(() =>
                    requestAnimationFrame(resolve)
                )
            );

            if (id !== requestId) return;

            const canvas = c.querySelector("canvas");

            if (!canvas) {
                throw new Error("Chart canvas not created");
            }

            publishPNG(canvas);

            b.textContent = "📍";
            b.title =
                `Location: ${lat.toFixed(4)}, ${lon.toFixed(4)}`;

        } catch (e) {
            if (id === requestId) reportError(e);

        } finally {
            if (id === requestId) b.disabled = false;
        }
    }

    // Current location button
    b.onclick = () => {
        if (!navigator.geolocation) {
            alert("Geolocation unavailable");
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
                    2: "Position unavailable. Check Location Services.",
                    3: "Location request timed out. Try again."
                };

                b.disabled = false;
                b.textContent = "📍";

                const message =
                    messages[error.code] || error.message;

                b.title = message;

                alert(
                    message +
                    "\nOriginal coordinates retained: " +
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

    // Initial load using hardcoded fallback coordinates
    try {
        await loadLibrary();
        await loadWeather(DEFAULT_LAT, DEFAULT_LON);
    } catch (e) {
        reportError(e);
    }

})();
