
(async () => {
    const lat0 = 53.2220301;
    const lon0 = 18.0544024;

    const c = document.createElement("div");
    const b = document.createElement("button");

    c.style.cssText =
        "position:fixed;left:-9999px;top:0;width:180px;height:85px";

    b.textContent = "📍";
    b.title = "Use current location";
    b.style.cssText =
        "position:fixed;top:8px;right:8px;z-index:999999;" +
        "font:11px Arial;padding:3px 7px;border:1px solid #aaa;" +
        "border-radius:5px;background:white;color:#555";

    document.body.append(c, b);

    let u;

    function showError(e) {
        console.error("Pressure chart:", e);
        b.textContent = "⚠️";
        b.title = e.message || String(e);
        alert("Pressure chart error: " + (e.message || e));
    }

    // Load uPlot
    async function loadUPlot() {
        if (window.uPlot) return;

        await new Promise((resolve, reject) => {
            const s = document.createElement("script");

            s.src =
                "https://unpkg.com/uplot@1.6.30/dist/uPlot.iife.min.js";

            s.onload = resolve;
            s.onerror = () => reject(new Error("uPlot failed to load"));

            document.head.appendChild(s);
        });
    }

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

                    for (let i = 1; i < x.length; i++) {
                        if (new Date(x[i]).getHours() !== 0) continue;

                        const px = u.valToPos(x[i], "x", 1);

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
                        const py = u.valToPos(value, "p", 1);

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

    function nowLine(timestamp) {
        return {
            hooks: {
                draw: u => {
                    const px = u.valToPos(timestamp, "x", 1);
                    const { left, width, top, height } = u.bbox;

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

    async function load(lat, lon) {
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

            if (!j.hourly) {
                throw new Error("No hourly weather data returned");
            }

            const x = j.hourly.time.map(t => new Date(t).getTime());
            const p = j.hourly.pressure_msl.map(Number);
            const rain = j.hourly.precipitation.map(Number);
            const now = Date.now();

            if (u) u.destroy();

            const rMax = Math.max(
                1,
                ...rain.filter(Number.isFinite)
            );

            u = new uPlot({
                width: 180,
                height: 85,

                tzDate: t => new Date(t),

                padding: [6, 6, 6, 6],

                scales: {
                    x: { time: 1 },
                    p: { auto: true },
                    r: { range: [0, rMax] }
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
                                uPlot.tzDate(v).toLocaleDateString(
                                    "en-US",
                                    { month: "short", day: "2-digit" }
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
                            const a = Math.ceil(s.min / 2) * 2;
                            const z = Math.floor(s.max / 2) * 2;

                            return Array.from(
                                { length: Math.max(0, (z - a) / 2 + 1) },
                                (_, i) => a + i * 2
                            );
                        }
                    }
                ],

                series: [
                    {},
                    {
                        scale: "p",
                        stroke: "#ff8800",
                        width: 1,
                        points: { show: 0 }
                    },
                    {
                        scale: "r",
                        stroke: "#2b6cb0",
                        width: 1,
                        points: { show: 0 }
                    }
                ],

                plugins: [
                    nowLine(now),
                    refLines([1000, 1026]),
                    refLines([1013], "#008000"),
                    dayLines(x)
                ]

            }, [x, p, rain], c);

            // Wait until the canvas has been rendered
            await new Promise(resolve =>
                requestAnimationFrame(() =>
                    requestAnimationFrame(resolve)
                )
            );

            window.pressurePNG =
                c.querySelector("canvas").toDataURL("image/png");

            b.textContent = "📍";
            b.title = `Location: ${lat}, ${lon}`;

            console.log("pressure.png ready", lat, lon);

        } catch (e) {
            showError(e);

        } finally {
            b.disabled = false;
        }
    }

    // Location button
    b.onclick = () => {
        if (!navigator.geolocation) {
            alert("Geolocation unavailable");
            return;
        }

        b.disabled = true;
        b.textContent = "…";

        navigator.geolocation.getCurrentPosition(
            pos => {
                load(
                    pos.coords.latitude,
                    pos.coords.longitude
                );
            },

            err => {
                b.disabled = false;
                b.textContent = "📍";

                alert(
                    "Location unavailable: " +
                    err.message +
                    ". Original coordinates retained."
                );
            },

            {
                timeout: 12000,
                maximumAge: 300000
            }
        );
    };

    // Initial load using fallback coordinates
    try {
        await loadUPlot();
        await load(lat0, lon0);
    } catch (e) {
        showError(e);
    }

})();
