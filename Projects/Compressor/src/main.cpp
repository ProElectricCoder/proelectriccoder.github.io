#include "mainwindow.h"

#include <QApplication>
#include <QTimer>

int main(int argc, char *argv[])
{
    QApplication app(argc, argv);
    app.setApplicationName("Compressor");
    MainWindow window;
    window.show();
    QTimer::singleShot(0, &window, &MainWindow::setUpTools);
    return app.exec();
}
