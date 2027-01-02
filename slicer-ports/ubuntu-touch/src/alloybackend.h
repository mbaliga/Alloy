// SPDX-License-Identifier: AGPL-3.0-only
// Thin Qt adapter over the Qt-free alloycore. All decisions live in the core; this class reads files,
// converts types for QML and reads models and G-code off the UI thread. It opens no sockets.
#pragma once
#include <QFutureWatcher>
#include <QObject>
#include <QStringList>
#include <QUrl>
#include <QVariantList>
#include <vector>

#include "alloycore/preparation_session.hpp"

class AlloyBackend : public QObject {
    Q_OBJECT
    Q_PROPERTY(QVariantList models READ models NOTIFY modelsChanged)
    Q_PROPERTY(QVariantList placements READ placements NOTIFY modelsChanged)
    Q_PROPERTY(QString plateError READ plateError NOTIFY modelsChanged)
    Q_PROPERTY(double bedX READ bedX NOTIFY modelsChanged)
    Q_PROPERTY(double bedY READ bedY NOTIFY modelsChanged)
    Q_PROPERTY(QStringList printers READ printers CONSTANT)
    Q_PROPERTY(int printer READ printer NOTIFY modelsChanged)
    Q_PROPERTY(QString printerName READ printerName NOTIFY modelsChanged)
    Q_PROPERTY(bool importing READ importing NOTIFY importingChanged)
    Q_PROPERTY(QString importError READ importError NOTIFY importErrorChanged)
    Q_PROPERTY(bool busy READ busy NOTIFY busyChanged)
    Q_PROPERTY(bool gcodeChecked READ gcodeChecked NOTIFY gcodeChanged)
    Q_PROPERTY(bool gcodeValid READ gcodeValid NOTIFY gcodeChanged)
    Q_PROPERTY(QString gcodeName READ gcodeName NOTIFY gcodeChanged)
    Q_PROPERTY(QString gcodeReadError READ gcodeReadError NOTIFY gcodeChanged)
    Q_PROPERTY(QStringList gcodeErrors READ gcodeErrors NOTIFY gcodeChanged)
    Q_PROPERTY(QStringList gcodeNotes READ gcodeNotes NOTIFY gcodeChanged)
    Q_PROPERTY(QString notice READ notice CONSTANT)
    Q_PROPERTY(QString privacyText READ privacyText CONSTANT)
    Q_PROPERTY(QString aboutText READ aboutText CONSTANT)

public:
    explicit AlloyBackend(QObject* parent = nullptr);

    static constexpr qint64 kMaxModelBytes = 200LL * 1024 * 1024;
    static constexpr qint64 kMaxGcodeBytes = 128LL * 1024 * 1024;

    QVariantList models() const;
    QVariantList placements() const;
    QString plateError() const { return plateError_; }
    double bedX() const { return session_.volume.bedX; }
    double bedY() const { return session_.volume.bedY; }
    QStringList printers() const;
    int printer() const { return session_.printer(); }
    QString printerName() const { return printers().at(session_.printer()); }
    bool importing() const { return importing_; }
    QString importError() const { return importError_; }
    bool busy() const { return busy_; }
    bool gcodeChecked() const { return gcodeChecked_; }
    bool gcodeValid() const { return gcodeValid_; }
    QString gcodeName() const { return gcodeName_; }
    /// Why the picked file got no verdict: it could not be read, or it is not G-code. Empty once one did. Shown on the G-code tab, where it was picked.
    QString gcodeReadError() const { return gcodeReadError_; }
    QStringList gcodeErrors() const { return gcodeErrors_; }
    QStringList gcodeNotes() const { return gcodeNotes_; }
    QString notice() const;
    QString privacyText() const;
    QString aboutText() const;

    /// Accepts file:// URLs, plain paths, or a QVariantList of either (Content Hub hands back several). The files are read on
    /// another thread; those picked meanwhile wait their turn.
    Q_INVOKABLE void importModels(const QVariant& urls);
    Q_INVOKABLE void removeModel(int id);
    /// The plate is laid out for it, and a G-code verdict for another printer goes.
    Q_INVOKABLE void choosePrinter(int index);
    Q_INVOKABLE void inspectGcode(const QVariant& url);
    Q_INVOKABLE void clearImportError();

signals:
    void modelsChanged();
    void importErrorChanged();
    void importingChanged();
    void importFinished();
    void busyChanged();
    void gcodeChanged();
    void gcodeFinished();

private:
    struct GcodeOutcome {
        QString name;
        QString readError;
        alloy::GcodeSafetyReport report;
    };
    static QString toLocalPath(const QVariant& v);
    static std::vector<alloy::ReadModel> readFiles(const QStringList& paths);
    static GcodeOutcome scanFile(const QString& path, alloy::BuildVolume volume);
    void setImportError(const QString& e);
    void refreshReview();
    void onGcodeDone();
    void readWaiting();
    void onModelsRead();

    alloy::PreparationSession session_;
    alloy::PlateReview review_;
    QString plateError_;
    QString importError_;
    bool busy_ = false;
    int question_ = 0, asked_ = 0;  // which printer a G-code check is about
    bool gcodeChecked_ = false, gcodeValid_ = false;
    QString gcodeName_;
    QString gcodeReadError_;
    QStringList gcodeErrors_, gcodeNotes_;
    QFutureWatcher<GcodeOutcome> watcher_;
    bool importing_ = false;  // until what was read is on the plate, not only until it is read
    QStringList waiting_, errors_;
    QFutureWatcher<std::vector<alloy::ReadModel>> reader_;
};
