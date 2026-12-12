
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
            script.src = "https://unpkg.com/uplot@1.6.30/dist/uPlot.iife.min.js";
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
    }

    function dateTicks(u, axisIdx, min, max) {
        const ticks = [];
        const d = new Date(min * 1000);
        d.setHours(0, 0, 0, 0);

        for (
            let t = d.getTime() / 1000;
            t <= max;
            d.setDate(d.getDate() + 1), t = d.getTime() / 1000
        ) {
            if (t >= min) ticks.push(t);
        }
        return ticks;
    }

    // Darker, delicate dotted daily separators.
    function dayLines() {
        return {
            hooks: {
                draw: [
                    u => {
                        const ctx = u.ctx;
                        const d = new Date(u.scales.x.min * 1000);
                        d.setHours(0, 0, 0, 0);

                        ctx.save();
                        ctx.strokeStyle = "rgba(145,145,145,0.8)";
                        ctx.lineWidth = 0.6;
                        ctx.setLineDash([1, 2]);

                        for (
                            let t = d.getTime() / 1000;
                            t <= u.scales.x.max;
                            d.setDate(d.getDate() + 1),
                            t = d.getTime() / 1000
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

    // All DD labels are drawn inside the plotting area.
    function dayLabels() {
        return {
            hooks: {
                draw: [
                    u => {
                        const ctx = u.ctx;
                        const min = u.scales.x.min;
                        const max = u.scales.x.max;
                        const days = [];

                        const d = new Date(min * 1000);
                        d.setHours(0, 0, 0, 0);

                        for (
                            let t = d.getTime() / 1000;
                            t <= max;
                            d.setDate(d.getDate() + 1),
                            t = d.getTime() / 1000
                        ) {
                            const next = new Date(d);
                            next.setDate(next.getDate() + 1);

                            const start = Math.max(t, min);
                            const end = Math.min(next.getTime() / 1000, max);

                            if (end > start) {
                                days.push({
                                    date: String(d.getDate()).padStart(2, "0"),
                                    x: u.valToPos((start + end) / 2, "x", true)
                                });
                            }
                        }

                        if (!days.length) return;

                        ctx.save();
                        ctx.fillStyle = "#b5b5b5";
                        ctx.textBaseline = "alphabetic";

                        // Position labels just inside the bottom plot boundary.
                        const y = u.bbox.top + u.bbox.height - 2;

                        days.slice(0, -1).forEach(day => {
                            ctx.font = "5px Arial";
                            ctx.textAlign = "center";
                            ctx.fillText(day.date, day.x, y);
                        });

                        // Final DD followed by the smaller "day".
                        const last = days[days.length - 1];

                        ctx.font = "5px Arial";
                        const dateWidth = ctx.measureText(last.date).width;

                        ctx.font = "4px Arial";
                        const dayWidth = ctx.measureText("day").width;

                        const gap = 1;
                        const total = dateWidth + gap + dayWidth;

                        const left = Math.max(
                            u.bbox.left + 1,
                            Math.min(
                                last.x - total / 2,
                                u.bbox.left + u.bbox.width - total - 1
                            )
                        );

                        ctx.textAlign = "left";
                        ctx.font = "5px Arial";
                        ctx.fillText(last.date, left, y);

                        ctx.font = "4px Arial";
                        ctx.fillText("day", left + dateWidth + gap, y);

                        ctx.restore();
                    }
                ]
            }
        };
    }

    // Alternating pressure labels every 3 hPa, font 7px.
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
                        ctx.font = "7px Arial";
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
                            ctx.lineTo(u.bbox.left + u.bbox.width, y);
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
                        ctx.lineTo(x, u.bbox.top + u.bbox.height);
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
                            grid: { show: false },
                            ticks: { show: false },
                            splits: dateTicks,
                            values: () => [],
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
                        dayLabels()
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
        .catch(error => console.error("uPlot loading failed:", error));

})();
