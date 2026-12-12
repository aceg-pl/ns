
(function () {
    const DEFAULT_LAT = 53.2220301;
    const DEFAULT_LON = 18.0544024;

    const WIDTH = 180;
    const HEIGHT = 85;

    const container = document.createElement("div");
    container.style.cssText =
        "position:fixed;left:-9999px;top:0;width:180px;height:85px;background:transparent";
    document.body.appendChild(container);

    let chart;
    let requestId = 0;

    function loadLibrary() {
        return new Promise((resolve, reject) => {
            if (window.uPlot) return resolve();

            const script = document.createElement("script");
            script.src =
                "https://unpkg.com/uplot@1.6.30/dist/uPlot.iife.min.js";
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
    }

    // Daily ticks: uPlot callback signature (u, axisIdx, min, max).
    function dateTicks(u, axisIdx, min, max) {
        const ticks = [];
        const start = new Date(min * 1000);
        start.setHours(0, 0, 0, 0);

        for (
            let d = start.getTime() / 1000;
            d <= max;
            d += 86400
        ) {
            if (d >= min) ticks.push(d);
        }

        return ticks;
    }

    // Delicate grey daily separators.
    function dayLines() {
        return {
            hooks: {
                draw: [
                    u => {
                        const ctx = u.ctx;
                        const min = u.scales.x.min;
                        const max = u.scales.x.max;

                        const d = new Date(min * 1000);
                        d.setHours(0, 0, 0, 0);

                        ctx.save();
                        ctx.strokeStyle = "rgba(160,160,160,0.35)";
                        ctx.lineWidth = 0.5;
                        ctx.setLineDash([1, 3]);

                        for (
                            let t = d.getTime() / 1000;
                            t <= max;
                            t += 86400
                        ) {
                            const x = u.valToPos(t, "x", true);

                            ctx.beginPath();
                            ctx.moveTo(x, u.bbox.top);
                            ctx.lineTo(
                                x,
                                u.bbox.top + u.bbox.height
                            );
                            ctx.stroke();
                        }

                        ctx.restore();
                    }
                ]
            }
        };
    }

    // Draw the final date and small "day" suffix together.
    function dayTitle() {
        return {
            hooks: {
                draw: [
                    u => {
                        const ctx = u.ctx;
                        const max = u.scales.x.max;

                        const d = new Date(max * 1000);
                        d.setHours(0, 0, 0, 0);

                        const timestamp = d.getTime() / 1000;
                        const x = u.valToPos(timestamp, "x", true);

                        const date = String(d.getDate()).padStart(2, "0");

                        ctx.save();
                        ctx.textBaseline = "alphabetic";

                        ctx.font = "5px Arial";
                        const dateWidth = ctx.measureText(date).width;

                        ctx.font = "4px Arial";
                        const dayWidth = ctx.measureText("day").width;

                        const gap = 2;
                        const totalWidth = dateWidth + gap + dayWidth;

                        // Keep the complete label inside the canvas.
                        const left = Math.max(
                            1,
                            Math.min(
                                x - dateWidth / 2,
                                WIDTH - totalWidth - 1
                            )
                        );

                        const y =
                            u.bbox.top + u.bbox.height +
                            (u.axes[0].size || 10) - 2;

                        ctx.fillStyle = "#aaa";
                        ctx.textAlign = "left";

                        ctx.font = "5px Arial";
                        ctx.fillText(date, left, y);

                        ctx.font = "4px Arial";
                        ctx.fillText(
                            "day",
                            left + dateWidth + gap,
                            y
                        );

                        ctx.restore();
                    }
                ]
            }
        };
    }

    // Alternating pressure labels every 3 hPa.
    function pressureLabels() {
        return {
            hooks: {
                draw: [
                    u => {
                        const ctx = u.ctx;
                        const scale = u.scales.p;

                        const first = Math.ceil(scale.min / 3) * 3;
                        const last = Math.floor(scale.max / 3) * 3;

                        ctx.save();
                        ctx.font = "6px Arial";
                        ctx.fillStyle = "#aaa";
                        ctx.textBaseline = "middle";

                        let index = 0;

                        for (
                            let value = first;
                            value <= last;
                            value += 3
                        ) {
                            const y = u.valToPos(value, "p", true);

                            if (index % 2 === 0) {
                                ctx.textAlign = "left";
                                ctx.fillText(
                                    String(value),
                                    u.bbox.left + 2,
                                    y
                                );
                            } else {
                                ctx.textAlign = "right";
                                ctx.fillText(
                                    String(value),
                                    u.bbox.left + u.bbox.width - 2,
                                    y
                                );
                            }

                            index++;
                        }

                        ctx.restore();
                    }
                ]
            }
        };
    }

    function refLines(values, color = "#d33") {
        return {
            hooks: {
                draw: [
                    u => {
                        const ctx = u.ctx;

                        ctx.save();
                        ctx.strokeStyle = color;
                        ctx.lineWidth = 0.8;
                        ctx.setLineDash([3, 3]);

                        values.forEach(value => {
                            const y = u.valToPos(value, "p", true);

                            ctx.beginPath();
                            ctx.moveTo(u.bbox.left, y);
                            ctx.lineTo(
                                u.bbox.left + u.bbox.width,
                                y
                            );
                            ctx.stroke();
                        });

                        ctx.restore();
                    }
                ]
            }
        };
    }

    function nowLine(timestamp) {
        return {
            hooks: {
                draw: [
                    u => {
                        const x = u.valToPos(timestamp, "x", true);
                        const ctx = u.ctx;

                        ctx.save();
                        ctx.strokeStyle = "#f22";
                        ctx.lineWidth = 1;
                        ctx.setLineDash([3, 3]);

                        ctx.beginPath();
                        ctx.moveTo(x, u.bbox.top);
                        ctx.lineTo(
                            x,
                            u.bbox.top + u.bbox.height
                        );
                        ctx.stroke();

                        ctx.restore();
                    }
                ]
            }
        };
    }

    function publishPNG(canvas) {
        window.pressurePNG = canvas.toDataURL("image/png");

        const image =
            document.getElementById("i") ||
            document.getElementById("pressure");

        if (image) image.src = window.pressurePNG;

        window.dispatchEvent(new Event("pressurepngready"));
    }

    async function loadWeather(lat, lon) {
        const currentRequest = ++requestId;

        try {
            const params = new URLSearchParams({
                latitude: lat,
                longitude: lon,
                hourly: "pressure_msl,precipitation",
                past_days: "7",
                forecast_days: "7",
                timezone: "auto"
            });

            const response = await fetch(
                "https://api.open-meteo.com/v1/forecast?" + params
            );

            if (!response.ok)
                throw new Error("Weather data unavailable");

            const data = await response.json();

            if (currentRequest !== requestId) return;

            const hourly = data.hourly;

            const x = hourly.time.map(
                t => new Date(t).getTime() / 1000
            );

            const pressure = hourly.pressure_msl.map(Number);
            const rain = hourly.precipitation.map(Number);

            const rainMax = Math.max(1, ...rain);

            if (chart) {
                chart.destroy();
                chart = null;
            }

            const now = Date.now() / 1000;

            chart = new uPlot(
                {
                    width: WIDTH,
                    height: HEIGHT,
                    background: "transparent",
                    padding: [4, 3, 11, 3],

                    scales: {
                        x: { time: 1 },
                        p: { auto: 1 },
                        r: { range: [0, rainMax] }
                    },

                    axes: [
                        {
                            scale: "x",
                            stroke: "#aaa",

                            // Daily separators are drawn by dayLines().
                            grid: {
                                show: false
                            },

                            ticks: {
                                show: true,
                                stroke: "#777",
                                width: 0.5
                            },

                            splits: dateTicks,

                            values: (u, splits) =>
                                splits.map((v, i) => {
                                    // Last date is drawn with the small
                                    // "day" suffix by dayTitle().
                                    if (i === splits.length - 1) return "";

                                    const d = new Date(v * 1000);

                                    return String(d.getDate()).padStart(
                                        2,
                                        "0"
                                    );
                                }),

                            font: "5px Arial",
                            size: 10
                        },

                        {
                            scale: "p",
                            show: false
                        },

                        {
                            scale: "r",
                            show: false
                        }
                    ],

                    series: [
                        {},

                        {
                            label: "Pressure",
                            scale: "p",
                            stroke: "#ff8800",
                            width: 1
                        },

                        {
                            label: "Precipitation",
                            scale: "r",
                            stroke: "#2b6cb0",
                            width: 1
                        }
                    ],

                    plugins: [
                        dayLines(),
                        refLines([1000, 1026]),
                        refLines([1013], "#008000"),
                        nowLine(now),
                        pressureLabels(),
                        dayTitle()
                    ]
                },

                [x, pressure, rain],
                container
            );

            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    if (currentRequest !== requestId) return;

                    const canvas = container.querySelector("canvas");

                    if (canvas) publishPNG(canvas);
                });
            });

        } catch (error) {
            console.error("Pressure chart:", error);
        }
    }

    const button = document.createElement("button");
    button.textContent = "📍";
    button.style.cssText =
        "position:fixed;top:5px;right:5px;z-index:99999;background:transparent;border:0;font-size:16px";

    button.onclick = () => {
        if (!navigator.geolocation) {
            alert("Geolocation is not supported.");
            return;
        }

        navigator.geolocation.getCurrentPosition(
            position => {
                loadWeather(
                    position.coords.latitude,
                    position.coords.longitude
                );
            },

            error => {
                const messages = {
                    1: "Location permission denied.",
                    2: "Location unavailable.",
                    3: "Location request timed out."
                };

                alert(
                    (messages[error.code] || "Location error.") +
                    " Keeping original coordinates."
                );
            },

            {
                enableHighAccuracy: true,
                timeout: 10000,
                maximumAge: 300000
            }
        );
    };

    document.body.appendChild(button);

    loadLibrary()
        .then(() => loadWeather(DEFAULT_LAT, DEFAULT_LON))
        .catch(error =>
            console.error("uPlot loading failed:", error)
        );

})();
