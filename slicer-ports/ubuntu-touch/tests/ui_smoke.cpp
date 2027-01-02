// SPDX-License-Identifier: AGPL-3.0-only
// Headless UI smoke test: loads the real Main.qml (offscreen platform, software scene graph), drives the
// real widgets with synthetic mouse clicks, checks backend state and that each tab actually renders pixels.
// This proves the QML parses/binds and the C++ adapter works under Qt 5.15. It proves NOTHING about Lomiri,
// the Content Hub, AppArmor, touch input or a real GPU: those are NEEDS-DEVICE-VALIDATION.
#include <QDir>
#include <QFile>
#include <QGuiApplication>
#include <QImage>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QQuickItem>
#include <QQuickItemGrabResult>
#include <QSharedPointer>
#include <QQuickWindow>
#include <QSignalSpy>
#include <QTemporaryDir>
#include <QThread>
#include <QtTest>

#include "alloybackend.h"

class UiSmoke : public QObject {
    Q_OBJECT
    AlloyBackend backend_;
    QQmlApplicationEngine engine_;
    QQuickWindow* window_ = nullptr;
    QTemporaryDir tmp_;
    QString outDir_;

    static QQuickItem* walk(QQuickItem* root, const QString& name) {
        if (root->objectName() == name) return root;
        for (QQuickItem* c : root->childItems())
            if (QQuickItem* r = walk(c, name)) return r;
        return nullptr;
    }
    QQuickItem* find(const QString& name) {
        auto* item = walk(window_->contentItem(), name);
        if (!item) qFatal("missing QML object %s", qPrintable(name));
        return item;
    }
    QQuickItem* findOrNull(const QString& name) { return walk(window_->contentItem(), name); }
    void click(QQuickItem* item) {
        QVERIFY(item->isVisible());
        QPointF c = item->mapToScene(QPointF(item->width() / 2, item->height() / 2));
        QTest::mouseClick(window_, Qt::LeftButton, Qt::NoModifier, c.toPoint());
    }
    void snapshot(const QString& name, bool requireContent = true) {
        QTest::qWait(150);
        QSharedPointer<QQuickItemGrabResult> result = window_->contentItem()->grabToImage();
        if (!result) { QFAIL("grabToImage returned no result"); }
        QSignalSpy ready(result.data(), &QQuickItemGrabResult::ready);
        QVERIFY(ready.wait(3000));
        QImage img = result->image();
        QVERIFY(!img.isNull());
        QSet<QRgb> colours;
        for (int y = 0; y < img.height(); y += 3)
            for (int x = 0; x < img.width(); x += 3) colours.insert(img.pixel(x, y));
        if (requireContent) QVERIFY2(colours.size() > 4, qPrintable(name + ": rendered image looks blank"));
        if (!outDir_.isEmpty()) img.save(QDir(outDir_).filePath(name + ".png"));
    }
    QString write(const QString& name, const QByteArray& data) {
        QString p = tmp_.filePath(name);
        QFile f(p);
        if (!f.open(QIODevice::WriteOnly)) qFatal("cannot write %s", qPrintable(p));
        f.write(data);
        return p;
    }
    static QByteArray asciiTri(float side, float height) {
        return QByteArray("solid c\nvertex 0 0 0\nvertex ") + QByteArray::number(side) + " 0 0\nvertex 0 " + QByteArray::number(side) + " " +
               QByteArray::number(height) + "\nendsolid\n";
    }
    static QByteArray asciiTri(float s) { return asciiTri(s, s); }
    void setText(QQuickItem* field, const QString& text) {
        QVERIFY(field->setProperty("text", text));
        QTest::qWait(60);  // let bindings (button enabled state) and layout settle before a synthetic click
    }

    /// What was said about values in the app's own pages that depend on themselves.
    static QStringList& loops() { static QStringList all; return all; }
    static void listen(QtMsgType type, const QMessageLogContext& where, const QString& text) {
        if (text.contains("Binding loop") && text.contains("qrc:/qml")) loops() << text;
        if (before()) before()(type, where, text);
    }
    static QtMessageHandler& before() { static QtMessageHandler handler = nullptr; return handler; }

private slots:
    /// Every test starts with the A1 mini, also after one that stopped halfway with another printer.
    void init() { backend_.choosePrinter(0); loops().clear(); }
    void cleanup() { QVERIFY2(loops().isEmpty(), qPrintable(loops().join('\n'))); }

    void initTestCase() {
        QVERIFY(tmp_.isValid());
        outDir_ = qEnvironmentVariable("ALLOY_SMOKE_OUT");
        if (!outDir_.isEmpty()) QDir().mkpath(outDir_);
        before() = qInstallMessageHandler(listen);
        engine_.rootContext()->setContextProperty("backend", &backend_);
        engine_.load(QUrl("qrc:/qml/Main.qml"));
        QVERIFY(!engine_.rootObjects().isEmpty());
        window_ = qobject_cast<QQuickWindow*>(engine_.rootObjects().first());
        QVERIFY(window_);
        window_->show();
        QVERIFY(QTest::qWaitForWindowExposed(window_));
        QVERIFY2(loops().isEmpty(), qPrintable(loops().join('\n')));
    }

    void cleanupTestCase() { qInstallMessageHandler(before()); }

    void honestyBannerOnEveryActionTab() {
        QVERIFY(findOrNull("honestyBanner"));
        QVERIFY(backend_.notice().contains("does not slice"));
        QVERIFY(find("honestyBanner")->isVisible());
        snapshot("1-models-empty");
    }

    void contentHubFallsBackToPathEntryWhereModuleMissing() {
        // Lomiri.Content does not exist in this environment, so the dynamic Loader must fail soft.
        QVERIFY(find("modelPath")->isVisible());
        QVERIFY(findOrNull("modelChoose") == nullptr || !findOrNull("modelChoose")->isVisible());
    }

    void importTwoStlsThroughTheUi() {
        QString a = write("a.stl", asciiTri(40));
        QString b = write("b.STL", asciiTri(60));
        for (const QString& path : {a, b}) {
            setText(find("modelPath"), path);
            click(find("modelButton"));
        }
        // Files are read on another thread, one pick after the other.
        QTRY_VERIFY_WITH_TIMEOUT(!backend_.importing(), 5000);
        QCOMPARE(backend_.models().size(), 2);
        QVERIFY(backend_.plateError().isEmpty());
        QCOMPARE(backend_.placements().size(), 2);
        QCOMPARE(find("modelList")->property("count").toInt(), 2);
        // The plate drawing shows numbers, so the list has the same ones.
        for (const QVariant& each : backend_.placements()) {
            QVariantMap placed = each.toMap(), listed = backend_.models().at(placed["index"].toInt()).toMap();
            QString number = placed["label"].toString().section(' ', 0, 0);
            QCOMPARE(listed["title"].toString(), number + ". " + listed["name"].toString());
        }
        snapshot("2-models-two");
    }

    void rejectsNonStlWithAVisibleError() {
        setText(find("modelPath"), write("x.3mf", "PK"));
        click(find("modelButton"));
        QTRY_VERIFY_WITH_TIMEOUT(backend_.importError().contains("only STL"), 5000);
        QVERIFY(!backend_.importing());
        QVERIFY(find("importError")->isVisible());
        QCOMPARE(backend_.models().size(), 2);
        backend_.clearImportError();
    }

    void aSecondPickKeepsTheFirst() {
        const int before = backend_.models().size();
        backend_.importModels(write("first.stl", asciiTri(10)));
        // The reader is through by now, and nobody has taken over what it read.
        QThread::msleep(300);
        QVERIFY(backend_.importing());
        backend_.importModels(write("second.stl", asciiTri(12)));
        QTRY_VERIFY_WITH_TIMEOUT(!backend_.importing(), 5000);
        QCOMPARE(backend_.models().size(), before + 2);
        while (backend_.models().size() > before) backend_.removeModel(backend_.models().last().toMap()["id"].toInt());
    }

    void plateTabRendersAndTallPartIsReported() {
        find("tabs")->setProperty("currentIndex", 1);
        snapshot("3-plate");
        // 200 mm is more than the 180 mm build height. It is slim, so that the two others still have room beside it on the larger plate.
        backend_.importModels(write("tall.stl", asciiTri(60, 200)));
        QTRY_VERIFY_WITH_TIMEOUT(!backend_.importing(), 5000);
        QVERIFY2(backend_.plateError().contains("taller"), qPrintable(backend_.plateError()));
        QVERIFY(find("plateError")->isVisible());
        snapshot("4-plate-error");
        // An A1 is taller, and its plate is drawn instead.
        backend_.choosePrinter(1);
        QVERIFY2(backend_.plateError().isEmpty(), qPrintable(backend_.plateError()));
        QCOMPARE(backend_.placements().size(), 3);
        QCOMPARE(backend_.bedX(), 256.0);
        QCOMPARE(find("printerChoice")->property("currentIndex").toInt(), 1);
        snapshot("4-plate-a1");
        backend_.choosePrinter(0);
        backend_.removeModel(backend_.models().last().toMap()["id"].toInt());
        QVERIFY(backend_.plateError().isEmpty());
    }

    void plateFitsASidewaysScreenAndTheRestScrolls() {
        find("tabs")->setProperty("currentIndex", 1);
        const QSize upright = window_->size();
        for (const QSize& size : {QSize(640, 360), QSize(360, 640), upright}) {
            window_->resize(size);
            QTest::qWait(150);
            QQuickItem *scroll = find("plateScroll"), *canvas = find("plateCanvas");
            QVERIFY2(canvas->height() > 100 && canvas->height() <= scroll->height(), qPrintable(QString("plate %1 high in %2").arg(canvas->height()).arg(scroll->height())));
            const double content = scroll->property("contentHeight").toDouble();
            QVERIFY(content >= canvas->y() + canvas->height());
            if (size.width() > size.height()) QVERIFY(content > scroll->height() && scroll->property("interactive").toBool());
            snapshot(QString("3-plate-%1x%2").arg(size.width()).arg(size.height()));
        }
    }

    void gcodeCheckPassesAndFailsThroughTheUi() {
        find("tabs")->setProperty("currentIndex", 2);
        QSignalSpy done(&backend_, &AlloyBackend::gcodeFinished);
        setText(find("gcodePath"), write("good.gcode", "G28\nG90\nM83\nG92 E0\nG1 Z0.2\nG1 X10 Y10 E0.4\nM104 S0\nM140 S0\n"));
        click(find("gcodeButton"));
        QTRY_VERIFY_WITH_TIMEOUT(done.count() >= 1, 5000);  // signal may fire inside the click itself
        done.clear();
        QVERIFY(backend_.gcodeChecked() && backend_.gcodeValid());
        QCOMPARE(backend_.gcodeName(), QString("good.gcode"));
        snapshot("5-gcode-pass");

        setText(find("gcodePath"), write("bad.gcode", "G28\nG90\nM83\nG1 Z0.2\nG1 X180.6 Y10 E0.4\nM104 S0\nM140 S0\n"));
        click(find("gcodeButton"));
        QTRY_VERIFY_WITH_TIMEOUT(done.count() >= 1, 5000);  // signal may fire inside the click itself
        done.clear();
        QVERIFY(!backend_.gcodeValid());
        QVERIFY2(backend_.gcodeErrors().join('|').contains("build plate"), qPrintable(backend_.gcodeErrors().join('|')));
        snapshot("6-gcode-fail");
    }

    void missingFileIsReportedOnTheTabItWasPickedOn() {
        find("tabs")->setProperty("currentIndex", 2);
        QSignalSpy done(&backend_, &AlloyBackend::gcodeFinished);
        backend_.inspectGcode("/nonexistent/none.gcode");
        QTRY_VERIFY_WITH_TIMEOUT(done.count() >= 1, 5000);  // signal may fire inside the click itself
        done.clear();
        QVERIFY(backend_.gcodeReadError().contains("not found"));
        QVERIFY(find("gcodeReadError")->isVisible());
        // It is no trouble with a model, and the verdict of the file before it is gone.
        QVERIFY(backend_.importError().isEmpty());
        QVERIFY(!backend_.gcodeChecked() && backend_.gcodeErrors().isEmpty());
        QVERIFY(!find("gcodeVerdict")->isVisible());

        // A package or a model is no print with seven faults.
        for (const char* other : {"PK\x03\x04 and more", "solid c\nendsolid c\n"}) {
            backend_.inspectGcode(write("part.gcode.3mf", other));
            QTRY_VERIFY_WITH_TIMEOUT(done.count() >= 1, 5000);
            done.clear();
            QVERIFY2(backend_.gcodeReadError().contains("G-code"), qPrintable(backend_.gcodeReadError()));
            QVERIFY(!backend_.gcodeChecked() && !find("gcodeVerdict")->isVisible());
        }

        backend_.inspectGcode(write("good.gcode", "G28\nG90\nM83\nG92 E0\nG1 Z0.2\nG1 X10 Y10 E0.4\nM104 S0\nM140 S0\n"));
        QTRY_VERIFY_WITH_TIMEOUT(done.count() >= 1, 5000);
        QVERIFY(backend_.gcodeChecked() && backend_.gcodeReadError().isEmpty());
        QVERIFY(!find("gcodeReadError")->isVisible());
        QVERIFY(backend_.gcodeNotes().isEmpty());

        // How far the head of a P1S goes beside its plate is not known here: that is said, and is no fault.
        backend_.choosePrinter(2);
        done.clear();
        backend_.inspectGcode(write("wiped.gcode", "G28\nG90\nM83\nG0 X60 Y265\nG0 X60 Y60\nG1 Z0.2\nG1 X90 Y60 E1.2\nM104 S0\nM140 S0\n"));
        QTRY_VERIFY_WITH_TIMEOUT(done.count() >= 1, 5000);
        QVERIFY2(backend_.gcodeValid(), qPrintable(backend_.gcodeErrors().join('|')));
        QCOMPARE(backend_.gcodeNotes().size(), 1);
        QCOMPARE(find("gcodeErrors")->property("count").toInt(), 1);
        backend_.choosePrinter(0);
    }

    void aboutStatesNoNetworkAndNotAPort() {
        find("tabs")->setProperty("currentIndex", 3);
        QVERIFY(backend_.privacyText().contains("no networking"));
        QVERIFY(backend_.aboutText().contains("not a port"));
        snapshot("7-about");
    }
};

int main(int argc, char** argv) {
    qputenv("QT_QPA_PLATFORM", qgetenv("QT_QPA_PLATFORM").isEmpty() ? QByteArray("offscreen") : qgetenv("QT_QPA_PLATFORM"));
    QQuickWindow::setSceneGraphBackend(QSGRendererInterface::Software);
    QGuiApplication app(argc, argv);
    UiSmoke t;
    return QTest::qExec(&t, argc, argv);
}

#include "ui_smoke.moc"
