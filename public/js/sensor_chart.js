function createGradientRGB(ctx, color) {
    let gradient = ctx.createLinearGradient(0, 0, 0, 225);
    gradient.addColorStop(0, color.replace("rgb", "rgba").replace(")", ", 0.6)")); // Semi-transparent at top
    gradient.addColorStop(1, color.replace("rgb", "rgba").replace(")", ", 0)"));   // Fully transparent at bottom
    return gradient;
}

function createGradientRBGA(ctx, color) {
    let gradient = ctx.createLinearGradient(0, 0, 0, 320);
    gradient.addColorStop(0, color.replace("1)", "0.3)"));
    gradient.addColorStop(1, color.replace("1)", "0)"));
    return gradient;
}

function createSensorDataLineChart(chartID, labels = [], temperatures = [], humidities = [], sounds = [], lights = []) {
    let chartElement = document.getElementById(chartID);
    let ctx = chartElement.getContext("2d");

    // Đã chỉnh palette sáng hơn (Vivid & Lighter) và tăng opacity cho fill
    const COLORS = {
        temp:     { border: "#fa3838", fill: "rgba(248,113,113,0.08)"   }, // Bright Red
        humidity: { border: "#4295fc", fill: "rgba(96,165,250,0.08)"   }, // Bright Sky Blue
        sound:    { border: "#fb923c", fill: "rgba(251,146,60,0.08)"    }, // Bright Orange
        light:    { border: "#ffd325", fill: "rgba(250,204,21,0.08)"    }  // Bright Yellow
    };

    const commonDatasetOpts = {
        fill: true,
        tension: 0.4,
        borderWidth: 3,
        pointRadius: 3,
        pointHoverRadius: 6,
        pointBorderWidth: 2,
        pointBackgroundColor: "#fff"
    };

    let sensorChart = new Chart(chartElement, {
        type: "line",
        data: {
            labels: labels,
            datasets: [
                {
                    ...commonDatasetOpts,
                    label: "Temperature (°C)",
                    data: temperatures,
                    borderColor: COLORS.temp.border,
                    backgroundColor: COLORS.temp.fill,
                    pointBorderColor: COLORS.temp.border
                },
                {
                    ...commonDatasetOpts,
                    label: "Humidity (%)",
                    data: humidities,
                    borderColor: COLORS.humidity.border,
                    backgroundColor: COLORS.humidity.fill,
                    pointBorderColor: COLORS.humidity.border
                },
                {
                    ...commonDatasetOpts,
                    label: "Sound (dB)",
                    data: sounds,
                    borderColor: COLORS.sound.border,
                    backgroundColor: COLORS.sound.fill,
                    pointBorderColor: COLORS.sound.border
                },
                {
                    ...commonDatasetOpts,
                    label: "Light (Lux)",
                    data: lights,
                    borderColor: COLORS.light.border,
                    backgroundColor: COLORS.light.fill,
                    pointBorderColor: COLORS.light.border
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            plugins: {
                legend: {
                    display: true, position: "top", align: "end",
                    labels: { usePointStyle: true, pointStyle: "circle", padding: 18, font: { size: 12, weight: "600" } }
                },
                tooltip: {
                    backgroundColor: "rgba(15,23,42,0.85)", titleFont: { size: 12, weight: "700" },
                    bodyFont: { size: 12 }, padding: 12, cornerRadius: 8, caretSize: 5,
                    mode: "index", intersect: false
                }
            },
            scales: {
                x: {
                    reverse: false, // <-- Đã sửa: Tắt chế độ lộn ngược
                    grid: { display: false }, border: { display: false },
                    ticks: { font: { size: 11 }, color: "#94a3b8", maxRotation: 0 }
                },
                y: {
                    grid: { color: "rgba(148,163,184,0.15)", borderDash: [4, 4] },
                    border: { display: false, dash: [4, 4] },
                    ticks: { font: { size: 11 }, color: "#94a3b8", padding: 6 }
                }
            }
        }
    });
    return sensorChart;
}

function createFactoryLineChart(chartID, labels = [], F1 = [], F2 = [], F3 = [], F4 = []) {
    let chartElement = document.getElementById(chartID);
    let ctx = chartElement.getContext("2d");

    // Đã chỉnh mã màu RGB sáng và tươi hơn
    let f1Gradient = createGradientRGB(ctx, "rgb(255, 94, 126)");   // Coral Pink/Red
    let f2Gradient = createGradientRGB(ctx, "rgb(92, 179, 255)");   // Bright Azure
    let f3Gradient = createGradientRGB(ctx, "rgb(77, 238, 234)");   // Bright Cyan/Teal
    let f4Gradient = createGradientRGB(ctx, "rgb(255, 179, 71)");   // Bright Mango Orange

    let sensorChart = new Chart(chartElement, {
        type: "line",
        data: {
            labels: labels,
            datasets: [
                { label: "Workshop 1", fill: true, backgroundColor: f1Gradient, borderColor: "#FF5E7E", data: F1 },
                { label: "Workshop 2", fill: true, backgroundColor: f2Gradient, borderColor: "#5CB3FF", data: F2 },
                { label: "Workshop 3", fill: true, backgroundColor: f3Gradient, borderColor: "#4DEEEA", data: F3 },
                { label: "Workshop 4", fill: true, backgroundColor: f4Gradient, borderColor: "#FFB347", data: F4 }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: {
                legend: { display: true, position: "top" },
                tooltip: { intersect: false, mode: "index" }
            },
            scales: {
                x: {
                    reverse: false, // <-- Đã sửa: Tắt chế độ lộn ngược
                    grid: { color: "rgba(0,0,0,0.0)" },
                    title: { display: true, text: "Time" }
                },
                y: {
                    ticks: { stepSize: 10 }, min: 0, max: 100,
                    grid: { borderDash: [3, 3], color: "rgba(0,0,0,0.1)" },
                    title: { display: true, text: "Sensor Values" }
                }
            }
        }
    });
    return sensorChart;
}

function createDashboardSensorDataLineChart(chartID, labels = [], temperatures = [], humidities = [], sounds = [], lights = []) {
    let chartElement = document.getElementById(chartID);

    if (!chartElement) {
        return null;
    }

    const warmPalette = {
        temp:     { border: "#f97316", fill: "rgba(249, 116, 22, 0.09)" },
        humidity: { border: "#3b82f6", fill: "rgba(48, 114, 219, 0.14)" },
        sound:    { border: "#64748b", fill: "rgba(51, 56, 63, 0.07)" },
        light:    { border: "#ffe601", fill: "rgba(236, 200, 91, 0.2)" }
    };

    const commonDatasetOpts = {
        fill: true,
        tension: 0.38,
        borderWidth: 2.6,
        pointRadius: 2.5,
        pointHoverRadius: 5,
        pointBorderWidth: 2,
        pointBackgroundColor: "#ffffff"
    };

    return new Chart(chartElement, {
        type: "line",
        data: {
            labels: labels,
            datasets: [
                {
                    ...commonDatasetOpts,
                    label: "Temperature (°C)",
                    data: temperatures,
                    borderColor: warmPalette.temp.border,
                    backgroundColor: warmPalette.temp.fill,
                    pointBorderColor: warmPalette.temp.border
                },
                {
                    ...commonDatasetOpts,
                    label: "Humidity (%)",
                    data: humidities,
                    borderColor: warmPalette.humidity.border,
                    backgroundColor: warmPalette.humidity.fill,
                    pointBorderColor: warmPalette.humidity.border
                },
                {
                    ...commonDatasetOpts,
                    label: "Sound (dB)",
                    data: sounds,
                    borderColor: warmPalette.sound.border,
                    backgroundColor: warmPalette.sound.fill,
                    pointBorderColor: warmPalette.sound.border
                },
                {
                    ...commonDatasetOpts,
                    label: "Light (Lux)",
                    data: lights,
                    borderColor: warmPalette.light.border,
                    backgroundColor: warmPalette.light.fill,
                    pointBorderColor: warmPalette.light.border
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            plugins: {
                legend: {
                    display: true,
                    position: "top",
                    align: "end",
                    labels: {
                        usePointStyle: true,
                        pointStyle: "circle",
                        padding: 18,
                        color: "#6e655f",
                        font: { size: 12, weight: "600" }
                    }
                },
                tooltip: {
                    backgroundColor: "rgba(74, 66, 60, 0.92)",
                    titleFont: { size: 12, weight: "700" },
                    bodyFont: { size: 12 },
                    padding: 12,
                    cornerRadius: 10,
                    caretSize: 5,
                    mode: "index",
                    intersect: false
                }
            },
            scales: {
                x: {
                    reverse: false,
                    grid: { display: false },
                    border: { display: false },
                    ticks: {
                        font: { size: 11 },
                        color: "#9a8c81",
                        maxRotation: 0
                    }
                },
                y: {
                    grid: {
                        color: "rgba(160, 140, 120, 0.16)",
                        borderDash: [5, 5],
                        drawTicks: false
                    },
                    border: { display: false },
                    ticks: {
                        font: { size: 11 },
                        color: "#9a8c81",
                        padding: 6
                    }
                }
            }
        }
    });
}