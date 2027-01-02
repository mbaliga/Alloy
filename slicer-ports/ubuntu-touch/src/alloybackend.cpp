// SPDX-License-Identifier: AGPL-3.0-only
#include "alloybackend.h"

#include <QFile>
#include <QFileInfo>
#include <QJSValue>
#include <QVariantMap>
#include <QtConcurrent>
#include <algorithm>

using alloy::GcodeStream;

AlloyBackend::AlloyBackend(QObject* parent) : QObject(parent) {
    connect(&watcher_, &QFutureWatcher<GcodeOutcome>::finished, this, &AlloyBackend::onGcodeDone);
    connect(&reader_, &QFutureWatcher<std::vector<alloy::ReadModel>>::finished, this, &AlloyBackend::onModelsRead);
    refreshReview();
}

QString AlloyBackend::notice() const {
    return tr("This app looks at files and does not slice. What it shows is not approved for printing.");
}

QString AlloyBackend::privacyText() const {
    return tr("This app has no networking, no accounts and counts nothing. The system would block a connection even if it "
              "tried one. The files you choose stay on this device.");
}

QString AlloyBackend::aboutText() const {
    return tr("Looks at models and sliced files before you print them. It is not a port of the Android app: the engine that "
              "slices runs only there. The checks of a file and the way parts are laid out are the same as on Android.\n\n"
              "Licence: GNU AGPL-3.0. Source: github.com/mbaliga/Alloy");
}

QVariantList AlloyBackend::models() const {
    QVariantList out;
    for (const auto& m : session_.models()) {
        QVariantMap row;
        row["id"] = m.id;
        row["name"] = QString::fromStdString(m.name);
        row["title"] = QString::fromStdString(session_.listTitle(static_cast<int>(out.size())));
        row["width"] = m.bounds.width();
        row["depth"] = m.bounds.depth();
        row["height"] = m.bounds.height();
        row["triangles"] = static_cast<qulonglong>(m.mesh.triangleCount());
        out.push_back(row);
    }
    return out;
}

QVariantList AlloyBackend::placements() const {
    QVariantList out;
    const auto& ms = session_.models();
    for (const auto& p : review_.placements) {
        QVariantMap row;
        row["index"] = p.sourceIndex;
        row["label"] = QString::fromStdString(alloy::PreparationSession::plateLabel(p.sourceIndex, p.rotationDegrees == 90.0f));
        row["name"] = p.sourceIndex < static_cast<int>(ms.size()) ? QString::fromStdString(ms[p.sourceIndex].name) : QString();
        row["x"] = p.x;
        row["y"] = p.y;
        row["width"] = p.width;
        row["depth"] = p.depth;
        row["rotated"] = p.rotationDegrees == 90.0f;
        out.push_back(row);
    }
    return out;
}

// QML hands JS arrays/strings over as QJSValue wrapped in a QVariant; unwrap to plain QVariant types.
static QVariant unwrap(const QVariant& v) {
    return v.userType() == qMetaTypeId<QJSValue>() ? v.value<QJSValue>().toVariant() : v;
}

QString AlloyBackend::toLocalPath(const QVariant& in) {
    const QVariant v = unwrap(in);
    if (v.canConvert<QUrl>() && v.type() == QVariant::Url) {
        QUrl u = v.toUrl();
        return u.isLocalFile() ? u.toLocalFile() : u.toString();
    }
    QString s = v.toString();
    QUrl u(s);
    if (u.isLocalFile()) return u.toLocalFile();
    return s;
}

void AlloyBackend::setImportError(const QString& e) {
    if (e == importError_) return;
    importError_ = e;
    emit importErrorChanged();
}

void AlloyBackend::clearImportError() { setImportError(QString()); }

void AlloyBackend::refreshReview() {
    review_ = session_.review();
    plateError_ = QString::fromStdString(review_.error);
    emit modelsChanged();
}

QStringList AlloyBackend::printers() const {
    QStringList names;
    for (const auto& each : alloy::PreparationSession::printers()) names << QString::fromStdString(each.name);
    return names;
}

void AlloyBackend::choosePrinter(int index) {
    if (index == session_.printer()) return;
    session_.choosePrinter(index);
    refreshReview();
    // A file that is being checked now was asked about the other printer.
    ++question_;
    gcodeChecked_ = gcodeValid_ = false;
    gcodeErrors_.clear();
    gcodeNotes_.clear();
    gcodeReadError_.clear();
    emit gcodeChanged();
}

void AlloyBackend::importModels(const QVariant& urls) {
    const QVariant plain = unwrap(urls);
    const QVariantList list = plain.type() == QVariant::List ? plain.toList() : QVariantList{plain};
    for (const QVariant& v : list) waiting_ << toLocalPath(v);
    // A reader that is through still has to hand its models over, and a new one in its place would drop them.
    if (!importing_) readWaiting();
}

void AlloyBackend::readWaiting() {
    if (waiting_.isEmpty()) return;
    const QStringList paths = waiting_;
    waiting_.clear();
    importing_ = true;
    reader_.setFuture(QtConcurrent::run(&AlloyBackend::readFiles, paths));
    emit importingChanged();
}

std::vector<alloy::ReadModel> AlloyBackend::readFiles(const QStringList& paths) {
    std::vector<alloy::ReadModel> read;
    for (const QString& path : paths) {
        QFileInfo info(path);
        const QString name = info.fileName();
        QString problem;
        QByteArray bytes;
        QFile f(path);
        if (!info.isFile()) problem = name + ": not found, or it cannot be read";
        else if (info.size() > kMaxModelBytes) problem = name + ": larger than the 200 MB limit";
        else if (!f.open(QIODevice::ReadOnly)) problem = name + ": " + f.errorString();
        else bytes = f.readAll();
        if (problem.isEmpty()) {
            read.push_back(alloy::PreparationSession::read(name.toStdString(), std::vector<std::uint8_t>(bytes.begin(), bytes.end())));
        } else {
            alloy::ReadModel none;
            none.name = name.toStdString();
            none.error = problem.toStdString();
            read.push_back(none);
        }
    }
    return read;
}

void AlloyBackend::onModelsRead() {
    for (const auto& each : reader_.result()) {
        const auto added = session_.add(each);
        if (!added.ok) errors_ << QString::fromStdString(added.error);
    }
    refreshReview();
    if (!waiting_.isEmpty()) { readWaiting(); return; }
    setImportError(errors_.join('\n'));
    errors_.clear();
    importing_ = false;
    emit importingChanged();
    emit importFinished();
}

void AlloyBackend::removeModel(int id) {
    session_.remove(id);
    refreshReview();
}

AlloyBackend::GcodeOutcome AlloyBackend::scanFile(const QString& path, alloy::BuildVolume volume) {
    GcodeOutcome out;
    QFileInfo info(path);
    out.name = info.fileName();
    if (!info.isFile()) { out.readError = out.name + ": not found, or it cannot be read"; return out; }
    if (info.size() > kMaxGcodeBytes) { out.readError = out.name + ": larger than the 128 MB limit"; return out; }
    QFile f(path);
    if (!f.open(QIODevice::ReadOnly)) { out.readError = out.name + ": " + f.errorString(); return out; }
    GcodeStream stream{std::optional<alloy::BuildVolume>(volume)};
    QByteArray chunk(1 << 20, Qt::Uninitialized);
    std::string first;
    // Stream in 1 MiB chunks so a large file is never held in memory.
    while (true) {
        qint64 n = f.read(chunk.data(), chunk.size());
        if (n < 0) { out.readError = out.name + ": " + f.errorString(); return out; }
        if (n == 0) break;
        if (first.empty()) first.assign(chunk.constData(), static_cast<std::size_t>(std::min<qint64>(n, 4)));
        if (alloy::isPackage(first)) break;
        if (!stream.accept(chunk.constData(), static_cast<std::size_t>(n))) break;
    }
    out.report = stream.finish();
    const std::string other = alloy::notGcode(first, out.report);
    if (!other.empty()) out.readError = out.name + ": " + QString::fromStdString(other);
    return out;
}

void AlloyBackend::inspectGcode(const QVariant& url) {
    if (busy_) return;
    QString path = toLocalPath(url);
    busy_ = true;
    asked_ = question_;
    emit busyChanged();
    watcher_.setFuture(QtConcurrent::run(&AlloyBackend::scanFile, path, session_.volume));
}

void AlloyBackend::onGcodeDone() {
    GcodeOutcome o = watcher_.result();
    busy_ = false;
    if (asked_ != question_) { emit busyChanged(); emit gcodeFinished(); return; }
    // Whatever the last file came to is not about this one.
    gcodeReadError_ = o.readError;
    gcodeChecked_ = o.readError.isEmpty();
    gcodeName_ = o.name;
    gcodeValid_ = gcodeChecked_ && o.report.isValid();
    gcodeErrors_.clear();
    gcodeNotes_.clear();
    if (gcodeChecked_) {
        for (const auto& e : alloy::findings(o.report)) gcodeErrors_ << QString::fromStdString(e);
        for (const auto& n : o.report.notes) gcodeNotes_ << QString::fromStdString(n);
    }
    emit busyChanged();
    emit gcodeChanged();
    emit gcodeFinished();
}
