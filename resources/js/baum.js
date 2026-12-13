// Einstieg der Baum-Ansicht: liest die Daten, die TreePage in #baum ablegt (data-baum = Baum der Mitte im TreeApi-Format).
// Gerüst: Zeichnen, Navigation und Lebensweg folgen in Task 7.
const root = document.getElementById('baum');

if (root && root.dataset.baum) {
    JSON.parse(root.dataset.baum);
}
