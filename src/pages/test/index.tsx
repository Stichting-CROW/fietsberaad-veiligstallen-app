import React from 'react';
import { useRouter } from 'next/router';
import { useSession } from 'next-auth/react';
import { Button } from '~/components/Button';
import { userHasRight, canAccessFmsPermitsOverview } from '~/types/utils';
import { VSSecurityTopic } from '~/types/securityprofile';

const TestIndexPage: React.FC = () => {
  const router = useRouter();
  const { data: session } = useSession();
  const hasFietsberaadSuperadmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
  const hasFmsToegangOverzicht = canAccessFmsPermitsOverview(
    session?.user?.securityProfile,
    session?.user?.mainContactId
  );
  const handleNavigate = (path: string) => {
    router.push(path);
  };

  if (!session) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="bg-yellow-50 border border-yellow-300 rounded-lg shadow-sm p-6 max-w-2xl mx-auto">
          <div className="flex">
            <div className="flex-shrink-0">
              <svg className="h-6 w-6 text-yellow-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <div className="ml-3 flex-1">
              <h3 className="text-lg font-medium text-yellow-800 mb-2">
                Inloggen vereist
              </h3>
              <p className="text-sm text-yellow-700 mb-4">
                U moet ingelogd zijn om deze pagina te bekijken.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-2xl mx-auto">
        <h1 className="text-3xl font-bold text-gray-900 mb-8">
          Test Pagina's
        </h1>
        
        <div className="grid grid-cols-1 gap-6">
          <Button
            onClick={() => handleNavigate('/test/controle-overzicht')}
            className="py-6 px-8 text-center w-full"
            style={{
              backgroundColor: '#3B82F6',
            }}
          >
            Synchronisatie overzicht
          </Button>
          
          <Button
            onClick={() => handleNavigate('/test/transacties')}
            className="py-6 px-8 text-center w-full"
            style={{
              backgroundColor: '#3B82F6',
            }}
          >
            Transacties overzicht
          </Button>

          <Button
            onClick={() => handleNavigate('/test/wachtrij')}
            className="py-6 px-8 text-center w-full"
            style={{
              backgroundColor: '#3B82F6',
            }}
          >
            Wachtrij
          </Button>
          
          <Button
            onClick={() => window.open('/test/helpdesk', '_blank')}
            className="py-6 px-8 text-center w-full"
            style={{
              backgroundColor: '#3B82F6',
            }}
          >
            Fietsenstalling Helpdesk Overzicht
          </Button>
          
          <Button
            onClick={() => handleNavigate('/beheer/databasecbsgemeentecodes/0')}
            className="py-6 px-8 text-center w-full"
            style={{
              backgroundColor: '#3B82F6',
            }}
          >
            CBS Gemeentecodes
          </Button>

          {hasFmsToegangOverzicht && (
            <Button
              onClick={() => handleNavigate('/test/fms-toegang')}
              className="py-6 px-8 text-center w-full"
              style={{ backgroundColor: '#3B82F6' }}
            >
              FMS-toegang overzicht
            </Button>
          )}

          {hasFietsberaadSuperadmin && (
            <>
              <Button
                onClick={() => handleNavigate('/test/overdracht')}
                className="py-6 px-8 text-center w-full"
                style={{ backgroundColor: '#3B82F6' }}
              >
                overdracht
              </Button>
              <Button
                onClick={() => handleNavigate('/test/fms-api-compare')}
                className="py-6 px-8 text-center w-full"
                style={{ backgroundColor: '#3B82F6' }}
              >
                FMS API vergelijking
              </Button>
              <Button
                onClick={() => handleNavigate('/test/fms-write-tests')}
                className="py-6 px-8 text-center w-full"
                style={{ backgroundColor: '#3B82F6' }}
              >
                FMS schrijf-tests
              </Button>
            </>
          )}

          <Button
            onClick={() => handleNavigate('/test/fms-api-docs')}
            className="py-6 px-8 text-center w-full"
            style={{ backgroundColor: '#3B82F6' }}
          >
            FMS API documentatie v2 + v3 (Swagger)
          </Button>
          <Button
            onClick={() => handleNavigate('/docs/api')}
            className="py-6 px-8 text-center w-full"
            style={{ backgroundColor: '#3B82F6' }}
          >
            API v4 overzicht
          </Button>
          <Button
            onClick={() => handleNavigate('/docs/api/fms')}
            className="py-6 px-8 text-center w-full"
            style={{ backgroundColor: '#3B82F6' }}
          >
            Open data en FMS (Swagger)
          </Button>
          <Button
            onClick={() => handleNavigate('/docs/api/reporting/v4')}
            className="py-6 px-8 text-center w-full"
            style={{ backgroundColor: '#3B82F6' }}
          >
            Rapportage API v4 (Swagger)
          </Button>
          <Button
            onClick={() => handleNavigate('/test/fms-api-docs-migrate-v2')}
            className="py-6 px-8 text-center w-full"
            style={{ backgroundColor: '#3B82F6' }}
          >
            FMS migratie V2 → V4 (Swagger)
          </Button>
          <Button
            onClick={() => handleNavigate('/test/fms-api-docs-migrate-v3')}
            className="py-6 px-8 text-center w-full"
            style={{ backgroundColor: '#3B82F6' }}
          >
            FMS migratie V3 → V4 (Swagger)
          </Button>
          
        </div>

        {hasFietsberaadSuperadmin && (
          <>
            <h2 className="text-xl font-bold text-gray-900 mt-10 mb-4">Stalling status</h2>
            <div className="grid grid-cols-1 gap-6">
              <Button
                onClick={() => handleNavigate("/test/stalling-status")}
                className="py-6 px-8 text-center w-full"
                style={{ backgroundColor: "#3B82F6" }}
              >
                Stalling status
              </Button>
            </div>
          </>
        )}

        <h2 className="text-xl font-bold text-gray-900 mt-10 mb-4">Saldo</h2>
        <div className="grid grid-cols-1 gap-6">
          <Button
            onClick={() => handleNavigate('/test/saldo-overzicht')}
            className="py-6 px-8 text-center w-full"
            style={{ backgroundColor: '#3B82F6' }}
          >
            Saldo overzicht
          </Button>
          <Button
            onClick={() => handleNavigate('/test/account-report')}
            className="py-6 px-8 text-center w-full"
            style={{ backgroundColor: '#3B82F6' }}
          >
            Account rapport
          </Button>
          {hasFietsberaadSuperadmin && (
            <Button
              onClick={() => handleNavigate('/test/saldo-analyse')}
              className="py-6 px-8 text-center w-full"
              style={{ backgroundColor: '#3B82F6' }}
            >
              Saldo-eindrapport
            </Button>
          )}
        </div>

        <h2 className="text-xl font-bold text-gray-900 mt-10 mb-4">Reports</h2>
        <div className="grid grid-cols-1 gap-6">
          <Button
            onClick={() => handleNavigate('/beheer/report/pas')}
            className="py-6 px-8 text-center w-full"
            style={{ backgroundColor: '#3B82F6' }}
          >
            Operator Report
          </Button>
        </div>

        {hasFietsberaadSuperadmin && (
          <div className="mt-10">
            <h2 className="text-xl font-semibold text-gray-900 mb-4">Kosten</h2>
            <Button
              onClick={() => handleNavigate('/beheer/azurekosten')}
              className="py-6 px-8 text-center w-full"
              style={{ backgroundColor: '#0F766E' }}
            >
              Azure-kosten
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};

export default TestIndexPage;

