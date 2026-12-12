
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

    // Open-Meteo timestamps represent local wall-clock time parsed as UTC.
    function dayBoundaries(min, max) {
        const result = [];
        const d = new Date(min * 1000);
        d.setUTCHours(0, 0, 0, 0);

        for (let t = d.getTime() / 1000; t <= max;) {
            result.push(t);
            d.setUTCDate(d.getUTCDate() + 1);
            t = d.getTime() / 1000;
        }
        return result;
    }

    function dateTicks(u, axisIdx, min, max) {
        return dayBoundaries(min, max).filter(t => t >= min);
    }

    // Medium grey, fine dotted daily separators.
    function dayLines() {
        return {
            hooks: {
                draw: [u => {
                    const ctx = u.ctx;
                    ctx.save();
                    ctx.strokeStyle = "rgba(135,135,135,0.72)";
                    ctx.lineWidth = 0.55;
                    ctx.setLineDash([1, 2]);

                    for (const t of dayBoundaries(
                        u.scales.x.min,
                        u.scales.x.max
                    )) {
                        const x = u.valToPos(t, "x", true);
                        ctx.beginPath();
                        ctx.moveTo(x, u.bbox.top);
                        ctx.lineTo(x, u.bbox.top + u.bbox.height);
                        ctx.stroke();
                    }

                    ctx.restore();
                }]
            }
        };
    }

    // All DD labels inside the plotting rectangle.
    function dayLabels() {
        return {
            hooks: {
                draw: [u => {
                    const ctx = u.ctx;
                    const min = u.scales.x.min;
                    const max = u.scales.x.max;
                    const bounds = dayBoundaries(min, max);
                    const segments = [];

                    for (let i = 0; i < bounds.length; i++) {
                        const start = Math.max(min, bounds[i]);
                        const end = Math.min(max, bounds[i + 1] ?? max);

                        if (end > start) {
                            segments.push({
                                date: String(
                                    new Date(start * 1000).getUTCDate()
                                ).padStart(2, "0"),
                                x: u.valToPos(
                                    (start + end) / 2,
                                    "x",
                                    true
                                )
                            });
                        }
                    }

                    if (!segments.length) return;

                    ctx.save();
                    ctx.fillStyle = "#b5b5b5";
                    ctx.textBaseline = "bottom";

                    const y = u.bbox.top + u.bbox.height - 1;
                    const leftEdge = u.bbox.left + 1;
                    const rightEdge = u.bbox.left + u.bbox.width - 1;

                    segments.forEach((segment, i) => {
                        if (i !== segments.length - 1) {
                            ctx.font = "5px Arial";
                            ctx.textAlign = "center";
                            ctx.fillText(segment.date, segment.x, y);
                        }
                    });

                    // Final date followed by small "day".
                    const last = segments[segments.length - 1];

                    ctx.font = "5px Arial";
                    const dateWidth = ctx.measureText(last.date).width;

                    ctx.font = "4px Arial";
                    const suffixWidth = ctx.measureText("day").width;

                    const gap = 1;
                    const totalWidth = dateWidth + gap + suffixWidth;

                    const left = Math.max(
                        leftEdge,
                        Math.min(
                            last.x - totalWidth / 2,
                            rightEdge - totalWidth
                        )
                    );

                    ctx.textAlign = "left";
                    ctx.font = "5px Arial";
                    ctx.fillText(last.date, left, y);

                    ctx.font = "4px Arial";
                    ctx.fillText(
                        "day",
                        left + dateWidth + gap,
                        y
                    );

                    ctx.restore();
                }]
            }
        };
    }

    // Alternating pressure labels every 3 hPa.
    function pressureLabels() {
        return {
            hooks: {
                draw: [u => {
                    const ctx = u.ctx;
                    const scale = u.scales.p;

                    const first = Math.ceil(scale.min / 3) * 3;
                    const last = Math.floor(scale.max / 3) * 3;

                    const left = u.bbox.left + 2;
                    const right = u.bbox.left + u.bbox.width - 2;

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

                        ctx.textAlign =
                            index % 2 === 0 ? "left" : "right";

                        ctx.fillText(
                            String(value),
                            index % 2 === 0 ? left : right,
                            y
                        );

                        index++;
                    }

                    ctx.restore();
                }]
            }
        };
    }

    function refLines(values, color = "#d33") {
        return {
            hooks: {
                draw: [u => {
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
                }]
            }
        };
    }

    function nowLine(timestamp) {
        return {
            hooks: {
                draw: [u => {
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
                }]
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

            chart = new uPlot({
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
                    { scale: "p", show: false },
                    { scale: "r", show: false }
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
                    nowLine(Date.now() / 1000),
                    pressureLabels(),
                    dayLabels()
                ]
            }, [x, pressure, rain], container);

            requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                    if (currentRequest !== requestId) return;

                    const canvas = container.querySelector("canvas");
                    if (canvas) publishPNG(canvas);
                })
            );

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
            position => loadWeather(
                position.coords.latitude,
                position.coords.longitude
            ),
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
