// Сводные доли, посчитанные 29.12.2026 по архиву Uber владельца: 6 654 обычных заказа (без предзаказов и без посадок в аэропорту), 706 из них в MUC.
// hour — доля заказов в MUC по часу (Берлин). a / e — сколько поездок в MUC было в радиусе 1,5 км и сколько ожидалось по часу; старая половина архива с весом 0,5.
// k — осторожность: чем больше, тем ближе точка к среднему. Отдельных поездок и адресов здесь нет.
window.NAV_MODEL = { k: 20,
  hour: [0.0108,0.0099,0.0202,0.056,0.1145,0.1591,0.1809,0.1897,0.1832,0.1547,0.1325,0.1472,0.1639,0.1284,0.105,0.111,0.1058,0.0899,0.0678,0.0476,0.0359,0.0256,0.0182,0.0155],
  points: [
    { id: "ABC-14", name: "Messe München", where: "Messe Riem", area: "Messe Riem", ll: [48.136, 11.697], a: 18, e: 9.4 },
    { id: "ABC-92", name: "Dornach", where: "Aschheim-Dornach, рядом с Messe", area: "Dornach / Aschheim", ll: [48.1475, 11.686], a: 24, e: 15.3 },
    { id: "ABC-12", name: "Effnerplatz", where: "Arabellapark", area: "Arabellapark", ll: [48.1556, 11.6145], a: 17.5, e: 13.6 },
    { id: "ABC-91", name: "Ostbahnhof", where: "Haidhausen", area: "Ostbahnhof", ll: [48.1275, 11.604], a: 34.5, e: 29.1 },
    { id: "ABC-11", name: "Leopoldstraße / Ring", where: "Schwabing", area: "Schwabing (Leopoldstraße)", ll: [48.1715, 11.5866], a: 33, e: 33.1 },
    { id: "ABC-03", name: "Isartor", where: "Старый город", area: "Старый город", ll: [48.1355, 11.5822], a: 109, e: 113.4 },
    { id: "ABC-02", name: "Kardinal-Döpfner-Straße", where: "рядом Odeonsplatz", area: "Старый город", ll: [48.1414, 11.5752], a: 120.5, e: 128.8 },
    { id: "ABC-93", name: "Olympiapark", where: "Olympiapark / Milbertshofen", area: "Olympiapark", ll: [48.177, 11.556], a: 18.5, e: 22.6 },
    { id: "ABC-10", name: "Donnersbergerbrücke", where: "Arnulfstraße", area: "Donnersbergerbrücke", ll: [48.1425, 11.5365], a: 20.5, e: 25.7 },
    { id: "ABC-01", name: "Hauptbahnhof Süd", where: "Bayerstraße / Paul-Heyse-Straße", area: "Hauptbahnhof", ll: [48.1393, 11.5575], a: 85.5, e: 99.7 },
    { id: "ABC-21", name: "MOC Freimann", where: "Lilienthalallee", area: "Freimann", ll: [48.1878, 11.597], a: 12, e: 18.2 },
  ],
  // где ещё можно встать на замер (сами эти точки навигатор не предлагает: заказы там те же, что у соседних)
  stand: [
    { id: "ABC-08", name: "Odeonsplatz", ll: [48.1424, 11.5774] }, { id: "ABC-04", name: "Karlsplatz (Stachus)", ll: [48.139, 11.566] },
    { id: "ABC-09", name: "Maximilianstraße / кольцо", ll: [48.1392, 11.5838] }, { id: "ABC-18", name: "Lenbachplatz", ll: [48.1408, 11.568] },
    { id: "ABC-19", name: "Sendlinger-Tor-Platz", ll: [48.134, 11.567] }, { id: "ABC-20", name: "Stiglmaierplatz", ll: [48.1466, 11.559] },
  ] };
