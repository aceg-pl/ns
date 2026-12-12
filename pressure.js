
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
                        ctx.strokeStyle = "#555";
                        ctx.lineWidth = 0.6;
                        ctx.setLineDash([2, 3]);

                        for (
                            let t = d.getTime() / 1000;
                            t <= max;
                            t += 86400
                        ) {
                            const x = u.valToPos(t, "x", true);
                            ctx.beginPath();
                            ctx.moveTo(x, u.bbox.top);
                            ctx.lineTo(x, u.bbox.top + u.bbox.height);
                            ctx.stroke();
                        }

                        ctx.restore();
                    }
                ]
            }
        };
    }

    function pressureLabels() {
        return {
            hooks: {
                draw: [
                    u => {
                        const ctx = u.ctx;
                        const scale = u.scales.p;

                        // Actual plotting boundaries, not canvas edges.
                        const left =
                            u.valToPos(u.scales.x.min, "x", true) + 2;
                        const right =
                            u.valToPos(u.scales.x.max, "x", true) - 2;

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
                                    left,
                                    y
                                );
                            } else {
                                ctx.textAlign = "right";
                                ctx.fillText(
                                    String(value),
                                    right,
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

                            grid: {
                                show: true,
                                stroke: "#555",
                                width: 0.5,
                                dash: [2, 3]
                            },

                            ticks: {
                                show: true,
                                stroke: "#777",
                                width: 0.5
                            },

                            splits: dateTicks,

                            values: (u, splits) =>
                                splits.map(v => {
                                    const d = new Date(v * 1000);
                                    return String(d.getDate()).padStart(2, "0");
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
                        pressureLabels()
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
